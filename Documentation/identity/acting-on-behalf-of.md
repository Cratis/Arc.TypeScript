---
title: Act on behalf of a user
description: Verify AuthProxy's on-behalf forwards, in which an actor such as a support person acts for a user, and read the actor in a command.
---

AuthProxy can start an on-behalf session: an actor, such as a support person, works in the application as a user, for instance to reproduce what the user sees. Arc for TypeScript verifies each forward of such a session the way Arc on .NET does, runs the request as the represented user, and keeps the actor next to it.

## The forwarded headers

AuthProxy forwards an on-behalf session with the represented user's `x-ms-client-principal`, `x-ms-client-principal-id` and `x-ms-client-principal-name`, plus two headers of its own:

| Header | Carries |
| --- | --- |
| `x-cratis-on-behalf-actor` | The actor: base64 of its UTF-8 JSON client principal, in the same shape as `x-ms-client-principal` |
| `x-cratis-on-behalf-assertion` | A compact JWS, RS256, that binds the represented user, the actor, the tenant and the request |

The names are available as `OnBehalfOfHeaders.actor` and `OnBehalfOfHeaders.assertion`.

## Turn it on

On-behalf forwarding is off by default: a request carrying either header is not authenticated. Give Arc AuthProxy's issuer, audience and public signing keys, in code or under `Cratis:Arc:OnBehalfOf`:

```ts
import { ArcApplication } from '@cratis/arc.core';

const builder = ArcApplication.createBuilder({
    forwardedIdentity: { enabled: true, audience: 'my-app', keys: [{ keyId: 'k1', secretBase64: process.env.FORWARDED_IDENTITY_KEY! }] },
    onBehalfOf: {
        enabled: true,
        issuer: 'https://authproxy.example.com',
        audience: 'https://app.example.com',
        service: 'portal',
        signingKeys: [{ keyId: 'authproxy-2026', publicKeyPem: process.env.AUTHPROXY_ON_BEHALF_PUBLIC_KEY! }]
    }
});
```

- `issuer` and `audience` are AuthProxy's `OnBehalf:Attestation:Issuer` and `OnBehalf:Attestation:Audience`.
- `service`, when set, is this application's name in AuthProxy's `Services`; an assertion for another service is refused.
- Each signing key is an RSA public key of at least 2048 bits in PEM form. A private key, a key that is not PEM, a repeated key identifier, or a missing issuer, audience or key fails `new ArcServer` with `InvalidOnBehalfOfConfiguration`. A key shorter than 2048 bits is reported to the `logger` and refuses every forward signed with it. For rotation, add the new public key before AuthProxy signs with it.
- `clockSkewSeconds` is 30 by default.

With [`forwardedIdentity`](signed-forwarded-identity.md), the signed verifier checks the forward after AuthProxy's signature, which covers both headers. Under a [version 2 envelope](signed-forwarded-identity.md#configure-v2) the forward must also be an `on-behalf-session` credential, and the verified actor must be the actor the envelope signs in `x-cratis-act`; any other on-behalf header, or a forward on another credential kind, is refused. Without `forwardedIdentity`, pass the options to the header handler instead: `microsoftIdentityPlatform({ onBehalfOf })`.

## What Arc verifies

A forward is accepted only when every check passes:

1. The assertion is a compact JWS whose header has `alg` `RS256`, a configured `kid` and no `crit`, and whose signature verifies with that key.
2. `iss` is the issuer and `aud` is, or contains, the audience.
3. `nbf` and `exp` are present, the current time is within them allowing for the clock skew, and the assertion lives at most five minutes.
4. `purpose` is `on-behalf-forward`, and `svc` is the configured service when one is set.
5. `principal_hash` is the unpadded base64url SHA-256 of the exact `x-ms-client-principal`, `sub` is its `userId`, and the decoded `x-ms-client-principal-id` is the same.
6. `actor_hash` is the SHA-256 of the exact `x-cratis-on-behalf-actor`, and `act.sub` is the actor's `userId`.
7. When the request carries the tenant header (`tenancy.httpHeader`, `x-cratis-tenant-id` by default), `tenant` equals it.
8. When present, `htm` is the request method and `htu` the path the application received, compared after percent-decoding except `%2F`. A full URL is refused.
9. `jti` is present and has not been accepted before in this process within its lifetime.

The actor must be a valid client principal whose `userId` differs from the represented user's. A repeated or empty header, a missing assertion, or a failed check leaves the request unauthenticated: an endpoint that needs a user answers 401.

## Read the actor

The represented user is the principal; authorization evaluates the user, never the actor. The actor is `principal.actor`, with its id, its name (`userDetails`) and its roles, which never authorize anything:

```ts
const actor = context.principal?.actor;
if (actor) audit.record(ticket, { actedBy: actor.id, onBehalfOf: context.principal!.id });
```

With [`withChronicle`](../chronicle/index.md), the identity Chronicle records for a command is the actor, on behalf of the represented user.

## Rehearsals

An on-behalf session is pinned to the rehearsal AuthProxy started it in. Arc runs it in the rehearsal a version 3 proof carries, and in production without one; a version 2 envelope never carries a rehearsal. A rehearsal or overrides the session asks for itself are refused with 403 `not-proven`, even where the represented user could select them.

## Limits

- The replay memory is per process: with several instances, a captured assertion can be used once on each within its lifetime.
- Without `htm` and `htu` in the assertion, a captured forward can be replayed to another endpoint of the application, once per instance, within its lifetime.
