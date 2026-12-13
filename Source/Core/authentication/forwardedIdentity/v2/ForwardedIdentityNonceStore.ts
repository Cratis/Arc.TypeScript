// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import type { ForwardedIdentityNonceReservation } from './ForwardedIdentityNonceReservation.js';

/**
 * Remembers the nonces of accepted v2 envelopes. A fleet-wide store reserves `(audience, keyId, nonce)` atomically, in one
 * write shared by every replica and kept across restarts, and retains it through `timestamp + 60` inclusive. It never evicts
 * a live reservation to make room: when it cannot reserve safely it answers `Unavailable`, and the request is refused.
 */
export interface ForwardedIdentityNonceStore {
    /**
     * Reserve a nonce.
     * @param audience The configured audience.
     * @param keyId The key id of the envelope.
     * @param nonce The nonce exactly as sent.
     * @param timestamp The envelope's timestamp, Unix seconds.
     * @param now The verifier's current time, Unix seconds.
     */
    reserve(audience: string, keyId: string, nonce: string, timestamp: number, now: number):
        ForwardedIdentityNonceReservation | Promise<ForwardedIdentityNonceReservation>;
}
