<!-- Copyright (c) Cratis. All rights reserved. -->
<!-- Licensed under the MIT license. See LICENSE file in the project root for full license information. -->

# Signed forwarded identity v2 vectors

`forwarded-identity-v2-vectors.json` is an unchanged copy of Arc on .NET's published
[`forwarded-identity-v2-vectors.json` at `c1ce7d7`](https://github.com/Cratis/Arc/blob/c1ce7d74964192734c906fd29ac456c351a162db/Documentation/backend/csharp/asp-net-core/forwarded-identity-v2/forwarded-identity-v2-vectors.json),
the conformance vectors of the
[signed forwarded identity v2 wire contract](https://github.com/Cratis/Arc/blob/c1ce7d74964192734c906fd29ac456c351a162db/Documentation/backend/csharp/asp-net-core/signed-forwarded-identity-v2.md)
(Locked v1). Its SHA-256 is `4b833f0ab9e9d578762385a953a58e5614a4238f3b3f74997254fbc449026d74`.

The keys in it are public **TEST-ONLY** material. Never deploy them.

The Core suite `Source/Core/authentication/forwardedIdentity/v2/for_ForwardedIdentityV2Verifier/when_verifying_the_shared_vectors.ts`
runs all 220 cases and checks the canonical bytes of every accepted one. Never edit this copy to make a spec pass: update it
together with the upstream contract, in its own commit, and update the revision and hash above.
