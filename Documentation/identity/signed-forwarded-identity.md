---
title: Verify AuthProxy's signed forwarded identity
description: Configure forwardedIdentity so Arc for TypeScript verifies the identity AuthProxy signs, with the HMAC-SHA256 envelope (v1 and v3) or the ES256 envelope (v2), admits the forwarding peer by its client certificate, and trusts a rehearsal only under a version 3 proof.
---

<!-- Copyright (c) Cratis. All rights reserved. -->
<!-- Licensed under the MIT license. See LICENSE file in the project root for full license information. -->

AuthProxy can sign the identity it forwards to a backend. With `forwardedIdentity` enabled, Arc for TypeScript verifies that signature exactly as Arc on .NET does, so the identity headers are trusted because they are signed, not because they are present. There are three envelope versions:

| Version | Signature | Covers |
| --- | --- | --- |
| `v1` | HMAC-SHA256 with a shared secret | The identity headers |
| `v3` | HMAC-SHA256 with a shared secret | The identity headers and the [rehearsal](../rehearsals.md) AuthProxy confirmed |
| `v2` | ES256 with AuthProxy's private key; Arc holds only the public key | The identity headers, the credential metadata and a forwarded bearer token. Requires an admitted client certificate. |

Verification is off by default. Without it, see [Accept AuthProxy or EasyAuth identity headers](authproxy-easyauth.md) for the unsigned handler and the ingress boundary it needs.

## Configure v1 and v3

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

An invalid configuration fails `new ArcServer` with `InvalidForwardedIdentityConfiguration`; its message never contains a secret or a key. `forwardedIdentity` cannot be combined with `nativePrincipal`.

The verifier runs before the `authentication` handlers. A request without a forwarded credential (no signature, `x-ms-client-principal*` or `x-cratis-on-behalf*` header, and with v2 no credential metadata header) is left to the other handlers. A request with one is authenticated by its signature or not at all: a missing, malformed, stale, replayed or incorrectly signed credential fails authentication with 401, and there is no unsigned fallback. Rejections are passed to the server's `logger` as fixed reason codes, never with header values.

## What v1 and v3 cover

The envelope is one `x-cratis-forwarded-identity-signature` value, `v1.<kid>.<ts>.<nonce>.<mac>` or `v3.<kid>.<ts>.<nonce>.<mac>`. The MAC is HMAC-SHA256 over the audience, the key id, the timestamp, the nonce, the method, the escaped path (without the query) and every covered header, framed as Arc on .NET documents in its signed forwarded identity wire contract.

- Both versions cover every `x-ms-client-principal*` and `x-cratis-on-behalf*` header, `x-cratis-token-client-id`, `x-cratis-token-scope`, `x-cratis-tenant-id`, `tenant-id`, `x-cratis-microservice`, `service-id` and the tenant header of `tenancy.httpHeader`.
- Version 3 also covers `x-cratis-rehearsal`, `x-cratis-availability-overrides` and `x-cratis-availability-override-permission`. It proves their absence too: adding one after signing fails the MAC.
- The timestamp is accepted from 60 seconds in the past to 30 seconds in the future. A nonce is accepted once per process, and only after the MAC and the identity bindings check out, so an invalid attempt cannot use it up.
- After the MAC, the principal must decode as strict JSON with a non-blank `userId` equal to the RFC 8187 decoded `x-ms-client-principal-id`.

A Fetch `Headers` joins the values of a repeated header with a comma and a space. A repeated covered header therefore no longer has the value that was signed, and the request is rejected.

The principal is built as for the unsigned handler: the id is the forwarded subject, the name is `userDetails`, and the roles are `userRoles` plus the role claims.

## Admit the forwarding peer by its client certificate

With `clientCertificate.required`, Arc reads forwarded identity only from an immediate peer that presents a TLS client certificate issued by your private authority for an allowed DNS name. The certificate is read from the connection, never from a header. Version 2 requires it.

```typescript title="client-certificate-admission.ts"
import { readFileSync } from 'node:fs';
import { createServer } from 'node:https';
import express from 'express';
import { ArcServer } from '@cratis/arc.core';
import { cratisArc } from '@cratis/arc.express';

const arc = new ArcServer({
    forwardedIdentity: {
        enabled: true,
        audience: 'orders',
        keys: [{ keyId: 'k1', secretBase64: process.env.ARC_FORWARDED_IDENTITY_KEY ?? '' }],
        clientCertificate: {
            required: true,
            trustedCertificateAuthoritiesPath: '/etc/arc/forwarding-ca.pem',
            allowedDnsNames: ['authproxy.internal']
        }
    }
});

const app = express();
app.use(cratisArc(arc));
// Ask every peer for a certificate; Arc decides which one it admits.
createServer({ cert: readFileSync('/etc/arc/tls.crt'), key: readFileSync('/etc/arc/tls.key'), requestCert: true, rejectUnauthorized: false }, app)
    .listen(8443);
```

| Setting | Rule |
| --- | --- |
| `required` | `true` to admit only certificate-authenticated peers. Off by default. |
| `trustedCertificateAuthoritiesPath` | A PEM bundle of at most 1 MiB holding only authority certificates. System roots are never used. |
| `allowedDnsNames` | The DNS subject alternative names admitted for the peer. Wildcards are refused and the common name is never matched. |
| `reloadIntervalSeconds` | How often the bundle is reloaded, at least 5; 60 by default. A bundle that becomes unreadable or invalid is reported, and the last good one is kept. |

The certificate must chain to an authority in the bundle, be valid now, and allow client authentication. Required admission with a missing or invalid bundle, no DNS names or a wildcard fails `new ArcServer`. The bound settings are `Cratis:Arc:ForwardedIdentity:ClientCertificate:Required`, `:TrustedCertificateAuthoritiesPath`, `:AllowedDnsNames:0` and `:ReloadIntervalSeconds`.

When admission is required, every reader of forwarded identity asks it first. A v1 or v3 credential, or the headers the [unsigned handler](authproxy-easyauth.md) reads, from a peer that is not admitted are ignored and the request is anonymous; a v2 credential from such a peer fails with `hop`. Refused peers are reported at most once a minute per reason, with the certificate's SHA-256 fingerprint and subject, never a header value.

The listener must terminate TLS itself, so pass TLS through to the Node process: Express, Fastify and Hono on Node, and `runArc`, hand the socket's certificate to Arc. A TLS terminator in front cannot prove the peer by forwarding a certificate header. A Fetch-only host, such as Deno, Bun or an edge runtime, has no socket certificate, so required admission refuses every forwarded credential there.

## Configure v2

Version 2 is signed with AuthProxy's P-256 private key; Arc holds only the public keys, so a backend cannot forge identity for another. Configure `v2` with the audience of this backend in AuthProxy's resource catalog, the realm issuer, the public keys and a nonce store:

```typescript title="signed-forwarded-identity-v2.ts"
import { ArcServer } from '@cratis/arc.core';

const server = new ArcServer({
    forwardedIdentity: {
        enabled: true,
        clientCertificate: {
            required: true,
            trustedCertificateAuthoritiesPath: '/etc/arc/forwarding-ca.pem',
            allowedDnsNames: ['authproxy.internal']
        },
        v2: {
            audience: 'orders-api',
            realmIssuer: 'https://identity.example.com',
            keys: [{ keyId: 'k1', publicKeyPem: process.env.ARC_FORWARDED_IDENTITY_V2_PUBLIC_KEY ?? '' }],
            nonceStore: 'process-local'
        }
    }
});
```

| Setting | Rule |
| --- | --- |
| `v2.audience` | A lowercase slug of 1 to 64 characters, such as `orders-api` |
| `v2.realmIssuer` | The exact issuer a person's `x-cratis-issuer` must name |
| `v2.keys` | Public P-256 keys in PEM form with distinct ids. A private key, an RSA key or another curve fails `new ArcServer`. |
| `v2.nonceStore` | Required, never defaulted: `'process-local'` for one process, or a fleet-wide `ForwardedIdentityNonceStore` |
| `v2.bearerVerifier` | Verifies a bearer token AuthProxy forwards with the envelope; without it, a forwarded bearer is refused |

The bound settings are `Cratis:Arc:ForwardedIdentity:V2:Audience`, `:RealmIssuer`, `:Keys:0:KeyId`, `:Keys:0:PublicKeyPem` and `:NonceStore` (`process-local`). A nonce store object and a bearer verifier are given in code. With `v2` and without `audience` and `keys`, only version 2 is accepted and a v1 or v3 envelope fails with `version`; with both, each envelope is verified by its own version while you migrate.

### What v2 verifies

The envelope is `v2.<kid>.<ts>.<nonce>.<sig>`: a 16 byte nonce and a 64 byte `r || s` ES256 signature, both unpadded base64url. Verification runs in Arc on .NET's order and stops at the first failure:

1. The peer is admitted by its client certificate (`hop`).
2. There is exactly one envelope, strictly formed (`format`), of version 2 (`version`).
3. The timestamp is at most 60 seconds old and 30 seconds ahead (`freshness`), and the key id is configured (`key`).
4. The method, path and audience are valid (`request`), and the covered headers are each present once, printable ASCII, with the principal, its id and its name (`headers`). At most 64 covered headers and 32 KiB of canonical bytes are accepted (`bounds`).
5. The signature verifies over the canonical bytes (`signature`).
6. The principal decodes strictly, its `userId` equals the RFC 8187 decoded subject, and a person's subject is a lowercase UUID equal to `x-cratis-subject` when present (`identity`).
7. The credential metadata is valid for its kind (`metadata`): `x-cratis-credential-kind`, `x-cratis-credential-id`, the realm issuer, `x-cratis-idp`, `x-cratis-auth-time`, `x-cratis-acr`, `x-cratis-amr`, `x-cratis-act`, `x-cratis-grant-id`, `x-cratis-policy-epoch` and `x-cratis-sender-binding`.
8. A forwarded bearer is bound (`credential`): exactly one `Authorization: Bearer` value whose SHA-256 is the signed `x-cratis-forwarded-token-sha256`, verified by the `pat` verifier for a `<key>_pat_` token or the `oauth` verifier otherwise, for the signed account.
9. The nonce is reserved (`replay`, `store`). It is reserved last, so a request that fails any check cannot use it up. A store that cannot reserve safely refuses the request.

The covered headers are those of v1 and the credential metadata headers above, `x-cratis-forwarded-token-sha256`, and the tenant header of `tenancy.httpHeader`. Arc reads them from the host's raw header lines, so a repeated header is refused rather than joined. The canonical path is the raw request target as the host received it, including any path base, before `?`.

### The caller of a v2 envelope

A forwarded bearer's own verifier builds the caller; the envelope never does. Without a bearer, Arc builds the caller from the signed principal only for a person's direct `browser-session` (no actor, no grant, no on-behalf header), and for an `on-behalf-session` whose [on-behalf forward](acting-on-behalf-of.md) verifies and names the actor of `x-cratis-act`. Any other credential kind without a bearer, tenant headers that are empty or disagree, or an invalid token scope fails authentication. The reported detail names the reason: `credential`, `unsupported-profile`, `tenant-mismatch`, `metadata` or `invalid-actor`.

### Nonce stores

`'process-local'` remembers nonces in this process only: replicas and restarts do not share it. For more than one replica, implement `ForwardedIdentityNonceStore`: reserve `(audience, keyId, nonce)` atomically in one store every replica shares, keep it through `timestamp + 60`, and answer `Unavailable` rather than evict a live reservation.

### Key rotation

Add the new public key, switch AuthProxy to it, and remove the old key once its last envelope has expired: 60 seconds of lifetime plus 30 seconds of clock allowance.

### Interoperability

Arc for TypeScript runs every one of the 220 positive and negative cases of Arc on .NET's published v2 vectors, pinned in `ContractTests/ForwardedIdentity/v2`, and checks the canonical bytes of every accepted case.

## On-behalf forwards

A signed request carrying `x-cratis-on-behalf-actor` and `x-cratis-on-behalf-assertion` is authenticated only when the signature checks out **and** the forward passes [on-behalf verification](acting-on-behalf-of.md), configured with `onBehalfOf`. Without `onBehalfOf`, or with any other `x-cratis-on-behalf*` header, it is rejected. Under v2 the credential kind must be `on-behalf-session` and the verified actor must be the actor of `x-cratis-act`. An on-behalf session runs only in the rehearsal a version 3 proof carries.

## Rehearsals behind AuthProxy

| The request | Result |
| --- | --- |
| A version 3 proof covers `x-cratis-rehearsal` | It runs in that rehearsal, with the proven overrides and permission. AuthProxy confirmed the selection with `GET /.cratis/rehearsals/selectable`, so the application lock and the rehearsal's gates are not evaluated again. |
| `x-cratis-rehearsal` without a version 3 proof covering it, including under a version 1 or version 2 proof | Refused with 403: not proven |
| Overrides without a version 3 proof | Dropped; the request runs as declared |

Version 2 does not cover the rehearsal headers, so it never proves a rehearsal, as in Arc on .NET. A proof naming a rehearsal the application does not declare is refused as `undeclared`. On a Development host the rules for [direct requests](../rehearsals.md) still apply to requests without a proof.

## Limits

- The v1 and v3 replay memory is per process; replicas and restarts do not share it. For v2, select a fleet-wide nonce store when you run more than one replica.
- Client certificate admission needs a Node host that terminates TLS itself.
- The signature attests identity and its bindings, not tenant membership, request-body integrity or authorization. Keep TLS between AuthProxy and Arc and restrict who can reach the backend.

For v1 and v3 key rotation, add the new key first, switch AuthProxy to it, and remove the old key once its last envelope has expired: 60 seconds of lifetime plus 30 seconds of clock allowance.

## Related

- [Accept AuthProxy or EasyAuth identity headers](authproxy-easyauth.md)
- [Act on behalf of a user](acting-on-behalf-of.md)
- [Rehearsals](../rehearsals.md)
