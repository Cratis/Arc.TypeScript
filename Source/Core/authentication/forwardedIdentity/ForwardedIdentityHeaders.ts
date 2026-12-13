// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.

/** The headers of the signed forwarded identity wire contract. */
export const ForwardedIdentityHeaders = {
    /** The envelope: `v1.<kid>.<ts>.<nonce>.<mac>` or `v3.<kid>.<ts>.<nonce>.<mac>`. */
    signature: 'x-cratis-forwarded-identity-signature',
    /** The base64 encoded client principal. Every header starting with it is covered. */
    principal: 'x-ms-client-principal',
    /** The subject; equal to the principal's `userId` after RFC 8187 decoding. */
    principalId: 'x-ms-client-principal-id',
    /** The display name. */
    principalName: 'x-ms-client-principal-name',
    /** Every header starting with it is covered; it marks an on-behalf forward. */
    onBehalfPrefix: 'x-cratis-on-behalf',
    /** The other headers every version covers when present. */
    covered: ['x-cratis-token-client-id', 'x-cratis-token-scope', 'x-cratis-tenant-id', 'tenant-id', 'x-cratis-microservice', 'service-id'],
    /** The headers version 3 covers as well when present: the rehearsal AuthProxy confirmed, the overrides and their permission. */
    rehearsal: ['x-cratis-rehearsal', 'x-cratis-availability-overrides', 'x-cratis-availability-override-permission']
} as const;
