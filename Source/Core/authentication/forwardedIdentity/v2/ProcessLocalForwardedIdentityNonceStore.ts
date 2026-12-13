// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import { ForwardedIdentityNonceReservation } from './ForwardedIdentityNonceReservation.js';
import type { ForwardedIdentityNonceStore } from './ForwardedIdentityNonceStore.js';

/**
 * Reserves nonces in this process only: replicas and restarts do not share it, so it is not a fleet-wide replay guarantee.
 * Select it explicitly, for one process or local development; it is never chosen for you. A full store answers
 * `Unavailable` rather than evict a live reservation.
 */
export class ProcessLocalForwardedIdentityNonceStore implements ForwardedIdentityNonceStore {
    readonly #entries = new Set<string>();
    readonly #expirations = new Map<number, string[]>();
    readonly #order: number[] = [];

    constructor(readonly capacity = 100_000) { }

    /** @inheritdoc */
    reserve(audience: string, keyId: string, nonce: string, timestamp: number, now: number): ForwardedIdentityNonceReservation {
        while (this.#order.length && this.#order[0]! < now) {
            const expiry = this.#order.shift()!;
            for (const key of this.#expirations.get(expiry) ?? []) this.#entries.delete(key);
            this.#expirations.delete(expiry);
        }
        const key = `${audience}\n${keyId}\n${nonce}`;
        if (this.#entries.has(key)) return ForwardedIdentityNonceReservation.Replayed;
        if (this.#entries.size >= this.capacity) return ForwardedIdentityNonceReservation.Unavailable;
        const expiresAt = timestamp + 60;
        let bucket = this.#expirations.get(expiresAt);
        if (!bucket) {
            bucket = [];
            this.#expirations.set(expiresAt, bucket);
            const at = this.#order.findIndex(expiry => expiry > expiresAt);
            this.#order.splice(at < 0 ? this.#order.length : at, 0, expiresAt);
        }
        bucket.push(key);
        this.#entries.add(key);
        return ForwardedIdentityNonceReservation.Reserved;
    }
}
