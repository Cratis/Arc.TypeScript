---
title: Verify AuthProxy's signed forwarded identity
description: Configure forwardedIdentity so Arc for TypeScript verifies the HMAC-SHA256 envelope AuthProxy signs, and trusts a rehearsal only under a version 3 proof.
---

<!-- Copyright (c) Cratis. All rights reserved. -->
<!-- Licensed under the MIT license. See LICENSE file in the project root for full license information. -->

AuthProxy can sign the identity it forwards to a backend. With `forwardedIdentity` enabled, Arc for TypeScript verifies that signature exactly as Arc on .NET does, so the identity headers are trusted because they are signed, not because they are present. The signature also carries the [rehearsal](../rehearsals.md) AuthProxy confirmed: behind a verifier, Arc runs a request in a rehearsal only when a version 3 proof covers it.

Verification is off by default. Without it, see [Accept AuthProxy or EasyAuth identity headers](authproxy-easyauth.md) for the unsigned handler and the ingress boundary it needs.

## Configure the verifier

Give the server the audience and the keys AuthProxy signs with for this backend:

```typescript title="signed-forwarded-identity.ts"
import { ArcServer } from '@cratis/arc.core';

const server = new ArcServer({
    forwardedIdentity: {
        enabled: true,
        audience: 'orders',
        keys: [{ keyId: 'k1', secretBase64: process.env.ARC_FORWARDED_IDENTITY_KEY ?? '' }]
    }
});
```

An application built with `ArcApplication.createBuilder()` binds the same settings from `Cratis:Arc:ForwardedIdentity`, for example `Cratis__Arc__ForwardedIdentity__Enabled=true`, `Cratis__Arc__ForwardedIdentity__Audience=orders`, `Cratis__Arc__ForwardedIdentity__Keys__0__KeyId=k1` and `Cratis__Arc__ForwardedIdentity__Keys__0__SecretBase64` from your secret provider. Settings given in code replace the bound ones key by key.

| Setting | Rule |
| --- | --- |
| `enabled` | Must be `true`; anything else verifies nothing |
| `audience` | The audience AuthProxy signs for: 1 to 128 printable ASCII characters. It is never taken from the request. |
| `keys` | 1 to 8 keys with distinct, case-sensitive ids of 1 to 64 `A-Z`, `a-z`, `0-9`, `_` or `-`. Each secret is exactly 32 random bytes, standard base64 encoded. |

An invalid configuration fails `new ArcServer` with `InvalidForwardedIdentityConfiguration`; its message never contains a secret. `forwardedIdentity` cannot be combined with `nativePrincipal`.

The verifier runs before the `authentication` handlers. A request without a forwarded credential (no signature, `x-ms-client-principal*` or `x-cratis-on-behalf*` header) is left to the other handlers. A request with one is authenticated by its signature or not at all: a missing, malformed, stale, replayed or incorrectly signed credential fails authentication with 401, and there is no unsigned fallback. Rejections are passed to the server's `logger` as fixed reason codes, never with header values.

## What the signature covers

The envelope is one `x-cratis-forwarded-identity-signature` value, `v1.<kid>.<ts>.<nonce>.<mac>` or `v3.<kid>.<ts>.<nonce>.<mac>`. The MAC is HMAC-SHA256 over the audience, the key id, the timestamp, the nonce, the method, the escaped path (without the query) and every covered header, framed as Arc on .NET documents in its signed forwarded identity wire contract.

- Both versions cover every `x-ms-client-principal*` and `x-cratis-on-behalf*` header, `x-cratis-token-client-id`, `x-cratis-token-scope`, `x-cratis-tenant-id`, `tenant-id`, `x-cratis-microservice`, `service-id` and the tenant header of `tenancy.httpHeader`.
- Version 3 also covers `x-cratis-rehearsal`, `x-cratis-availability-overrides` and `x-cratis-availability-override-permission`. It proves their absence too: adding one after signing fails the MAC.
- The timestamp is accepted from 60 seconds in the past to 30 seconds in the future. A nonce is accepted once per process, and only after the MAC and the identity bindings check out, so an invalid attempt cannot use it up.
- After the MAC, the principal must decode as strict JSON with a non-blank `userId` equal to the RFC 8187 decoded `x-ms-client-principal-id`.

A Fetch `Headers` joins the values of a repeated header with a comma and a space. A repeated covered header therefore no longer has the value that was signed, and the request is rejected.

The principal is built as for the unsigned handler: the id is the forwarded subject, the name is `userDetails`, and the roles are `userRoles` plus the role claims.

## On-behalf forwards

A signed request carrying `x-cratis-on-behalf-actor` and `x-cratis-on-behalf-assertion` is authenticated only when the signature checks out **and** the forward passes [on-behalf verification](acting-on-behalf-of.md), configured with `onBehalfOf`. Without `onBehalfOf`, or with any other `x-cratis-on-behalf*` header, it is rejected. An on-behalf session runs only in the rehearsal a version 3 proof carries.

## Rehearsals behind AuthProxy

| The request | Result |
| --- | --- |
| A version 3 proof covers `x-cratis-rehearsal` | It runs in that rehearsal, with the proven overrides and permission. AuthProxy confirmed the selection with `GET /.cratis/rehearsals/selectable`, so the application lock and the rehearsal's gates are not evaluated again. |
| `x-cratis-rehearsal` without a version 3 proof covering it, including under a version 1 proof | Refused with 403: not proven |
| Overrides without a version 3 proof | Dropped; the request runs as declared |

A proof naming a rehearsal the application does not declare is refused as `undeclared`. On a Development host the rules for [direct requests](../rehearsals.md) still apply to requests without a proof.

## Limits

- Replay memory is per process. Replicas and restarts do not share it.
- The client certificate admission and the ES256 version 2 contract of Arc on .NET are not implemented.
- The signature attests identity and its bindings, not tenant membership, request-body integrity or authorization. Keep TLS between AuthProxy and Arc and restrict who can reach the backend.

For key rotation, add the new key first, switch AuthProxy to it, and remove the old key once its last envelope has expired: 60 seconds of lifetime plus 30 seconds of clock allowance.

## Related

- [Accept AuthProxy or EasyAuth identity headers](authproxy-easyauth.md)
- [Rehearsals](../rehearsals.md)
