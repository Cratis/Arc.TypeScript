// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.

/**
 * Remembers the forwarded identity nonces this process accepted, each through its envelope's lifetime. Replay memory is
 * per process: it is not shared across replicas or restarts. A full cache fails closed rather than forget a live nonce.
 */
export class ForwardedIdentityReplayCache {
    /** The cache every verifier in the process shares unless given its own. */
    static readonly shared = new ForwardedIdentityReplayCache();
    readonly #entries = new Map<string, number>();

    constructor(readonly capacity = 100_000) { }

    /**
     * Reserve a nonce until `expires` (inclusive, Unix seconds).
     * @returns false when it was already accepted, or when the cache is full of live nonces.
     */
    tryReserve(audience: string, keyId: string, nonce: string, expires: number, now: number): boolean {
        const key = `${audience}\n${keyId}\n${nonce}`;
        const existing = this.#entries.get(key);
        if (existing !== undefined && existing >= now) return false;
        if (existing === undefined && this.#entries.size >= this.capacity) {
            for (const [entry, until] of this.#entries) if (until < now) this.#entries.delete(entry);
            if (this.#entries.size >= this.capacity) return false;
        }
        this.#entries.set(key, expires);
        return true;
    }
}
