---
title: Development users and tenants
description: Offer fixture users and tenants to local development tooling through /.cratis/users and /.cratis/tenants, and keep them out of production.
---

Local development tools, such as a user or tenant picker, need something to pick from. Hard-coding that list in the tool means it drifts from your application. Arc serves two discovery routes, anonymous by default only in Development, which return nothing until you opt in with fixture data from your own code.

## Opt in

```typescript
const builder = ArcApplication.createBuilder({
    environmentName: 'Development',
    development: true,
    developmentUsers: () => [{
        microsoftIdentity: {
            identityProvider: 'development',
            userId: 'ada',
            userDetails: 'Ada',
            userRoles: ['editor'],
            claims: [{ typ: 'tenants', val: 'acme' }]
        }
    }],
    developmentTenants: () => [{ id: 'acme', name: 'Acme' }]
});
```

`GET /.cratis/users` and `GET /.cratis/tenants` return `[]` until you set `development: true` and supply `developmentUsers(context)` or `developmentTenants(context)`. Each option takes a provider function, a promise-returning function, or an array of them; results are aggregated in order.

| Route | Entry shape |
| --- | --- |
| `/.cratis/users` | `{ microsoftIdentity: { identityProvider, userId, userDetails, userRoles, claims: [{ typ, val }] }, details? }` |
| `/.cratis/tenants` | `{ id, name }` |

Results are capped at 100 entries and 32 KiB, keep provider order and duplicates, and an invalid or failing provider answers a generic 500. Each request gets its own service scope.

:::danger[Fixtures only]
Both routes follow the [discovery access policy](../introspection/index.md#production-access). They are anonymous in Development by default; the `development` flag alone does not make them anonymous. Never return secrets, production user inventories, or real tenant memberships. A development user entry is not a credential and does not authenticate anyone.
:::

Tenant resolution is separate: listing a tenant here does not select or authorize it. See [Tenancy](../tenancy/index.md).

:::caution[Tenancy rules apply to these routes too]
The discovery routes resolve a tenant like every other request. With `tenancy.required`, an anonymous request without a tenant answers 400. With `tenancy.membershipClaim`, a request that names a tenant answers 403, because an anonymous caller has no membership claim. Leave `required` off in the local configuration that serves a picker.
:::

## What a picker does with the list

A tool such as [Lens](/tools/lens/) reads both routes to fill its pickers, then sends identity and tenant headers with your application's requests. Arc only turns those identity headers into a principal when you registered `microsoftIdentityPlatform()`. [Simulate a signed-in user locally](local-development.md) shows that setup on a loopback host.

## Tell the tool which headers to send

`GET /.cratis/context` tells a tool such as Lens how to present the selected tenant and user, so the tool needs no
knowledge of your setup:

```json
{
  "tenantHeader": "x-cratis-tenant-id",
  "replaceIdentityHeaders": false,
  "headers": [{ "name": "x-client-id", "value": "{user.id}", "description": "The subject the gateway authenticated" }]
}
```

`tenantHeader` is `tenancy.httpHeader` (default `x-cratis-tenant-id`) when the header is among the tenant sources, and `null`
otherwise (a query, a claim, a fixed tenant, or your own `tenancy.resolve`), where a tool cannot select a tenant by a header.
`headers` comes from `developmentContext`, which needs `development: true`:

```ts
new ArcServer({
    development: true,
    developmentContext: {
        headers: [
            { name: 'x-client-id', value: '{user.id}', description: 'The subject the gateway authenticated' },
            { name: 'x-org-id', value: '{user.claims.org_id}' }
        ]
    }
});
```

A value may use variables the tool fills from the selected user and tenant (`{user.id}`, `{user.name}`, `{user.roles}`,
`{user.claims.<type>}`, `{tenant.id}`, and more); a header it cannot fill is left out, and the developer can override each
value in the tool. `replaceIdentityHeaders: true` says the headers carry the identity, so the tool does not send the Microsoft
`x-ms-client-principal*` ones: use it when your authentication reads other headers. The route follows the same discovery
access policy as the users and tenants, and every Arc implementation serves the same contract.

## Related

- [Identity](index.md)
- [Simulate a signed-in user locally](local-development.md)
- [Tenant resolvers](../tenancy/resolvers.md)
