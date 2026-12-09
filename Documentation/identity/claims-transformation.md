---
title: Add roles and claims after authentication
description: Add the roles and claims your application grants to the authenticated principal with claims transformations and roles providers, whichever handler signed the caller in.
---

An authentication handler answers one question: who is calling? The first handler that recognizes the request decides, and handlers do not combine. The roles your application grants are a different question, and their source is usually your own: a membership, an access read model, a directory. They do not belong in the credential, and a second handler cannot add them.

Arc runs two kinds of step after authentication to add them.

## Return roles from your own source

A roles provider returns role names. Arc **adds** them to the roles the principal already has, without duplicates, so nothing the credential carried is removed.

```typescript title="Features/Access/rolesFromMembership.ts"
import { rolesFailed, rolesProvided, type RolesProvider } from '@cratis/arc.core';

export interface Memberships {
    rolesOf(subject: string): Promise<readonly string[] | undefined>;
}

export const rolesFromMembership = (memberships: Memberships): RolesProvider => async principal => {
    const roles = await memberships.rolesOf(principal.id);
    return roles === undefined ? rolesFailed('membership store unavailable') : rolesProvided(roles);
};
```

## Change anything else about the principal

A claims transformation returns the whole principal. It is the counterpart of ASP.NET Core's `IClaimsTransformation`.

```typescript title="Features/Access/withDepartment.ts"
import { transformed, type ClaimsTransformation } from '@cratis/arc.core';

export interface Directory {
    departmentOf(subject: string): Promise<string>;
}

export const withDepartment = (directory: Directory): ClaimsTransformation => async principal =>
    transformed({ ...principal, claims: { ...(principal.claims as object), department: await directory.departmentOf(principal.id) } });
```

Register both on the application:

```typescript
const server = new ArcServer({
    authentication: [microsoftIdentityPlatform()],
    claimsTransformations: [withDepartment(directory)],
    rolesProviders: [rolesFromMembership(memberships)]
});
```

## When they run

| Step | Runs | Receives |
| --- | --- | --- |
| `claimsTransformations` | first, in order | the principal the handler built, then what the one before returned |
| `rolesProviders` | after the transformations, in order | the principal with the roles the providers before added |

Both run once per request, after a handler (or the host, with `nativePrincipal`) authenticated the caller, and once when an observable query connection is accepted. They never run for an anonymous caller. `/.cratis/me`, `@authorize({ roles })` and policies all read the result.

## When a step cannot answer

Return `transformationFailed(reason)` or `rolesFailed(reason)`. Arc refuses the request as not authenticated (401) and writes the reason to the server log through `logger`; it is never sent to the caller. Arc never continues with fewer roles than the caller has, because that would turn an outage of your store into a quiet loss of access. A step that returns a principal that is not authenticated, or roles that are not strings, fails the same way. A thrown error is a 500, as anywhere in your code.

## Caching

Arc caches nothing a step returns, and calls each step once per request. Read from a source that is cheap to ask, such as a read model or an in-memory projection, and let that source decide how fresh its answer is.
