// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.

/**
 * Remembers the on-behalf assertions (`jti`) this process accepted, each until its expiry plus the clock skew. The memory is
 * per process: with several instances, a captured assertion can be used once on each within its lifetime. A full cache
 * fails closed rather than forget a live assertion.
 */
export class OnBehalfOfReplayCache {
    /** The cache every verifier in the process shares unless given its own. */
    static readonly shared = new OnBehalfOfReplayCache();
    readonly #seen = new Map<string, number>();

    constructor(readonly capacity = 100_000) { }

    /**
     * Record an assertion until `keepUntil` (Unix seconds).
     * @returns false when it was already accepted and is still live, or when the cache is full of live assertions.
     */
    tryRecord(tokenId: string, keepUntil: number, now: number): boolean {
        const until = this.#seen.get(tokenId);
        if (until !== undefined && until > now) return false;
        if (until === undefined && this.#seen.size >= this.capacity) {
            for (const [entry, expires] of this.#seen) if (expires <= now) this.#seen.delete(entry);
            if (this.#seen.size >= this.capacity) return false;
        }
        this.#seen.set(tokenId, keepUntil);
        return true;
    }
}
