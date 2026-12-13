// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import { readModelOverlaySeparator, ReadModelOverlayLayer } from './ReadModelOverlayLayer.js';

/**
 * What a query reads read models through: the read models of a rehearsal or branch on top of production's.
 *
 * Chronicle keeps the read models of a rehearsal or branch next to production's, in the same database, named with a suffix:
 * `{name}~{suffix}`. An instance a layer has is read from it; one it removed is hidden from the layers below, and the rest
 * is read from the layer below. A branch of production reads production as it was at its fork point; a branch of a
 * rehearsal reads the rehearsal as it is now.
 */
export class ReadModelOverlay {
    /** The overlay of production: no layer at all. */
    static readonly production = new ReadModelOverlay([], undefined);

    /**
     * @param layers - The layers above production, nearest first. Empty for production.
     * @param forkPoint - The sequence number production is read at, for a branch of production; undefined reads production
     * as it is now.
     */
    constructor(readonly layers: readonly ReadModelOverlayLayer[], readonly forkPoint: bigint | undefined) {
        this.layers = Object.freeze([...layers]);
        Object.freeze(this);
    }

    /** Whether this reads production only. */
    get isProduction(): boolean { return this.layers.length === 0; }

    /** The suffixes the read models of the layers are named with, nearest first. */
    get suffixes(): readonly string[] { return this.layers.map(layer => layer.suffix); }

    /** The overlay of a rehearsal. */
    static forRehearsal(rehearsal: string): ReadModelOverlay {
        return new ReadModelOverlay([ReadModelOverlayLayer.forRehearsal(rehearsal)], undefined);
    }

    /**
     * The overlay of a branch.
     * @param branch - The suffix of the branch, ten characters of lowercase base32 derived from its id.
     * @param rehearsal - The rehearsal the branch was started from, or undefined for a branch of production.
     * @param forkPoint - The sequence number of production the branch was forked at, for a branch of production. A branch of
     * a rehearsal sees the rehearsal live, so it has none.
     */
    static forBranch(branch: string, rehearsal: string | undefined, forkPoint: bigint | undefined): ReadModelOverlay {
        return rehearsal === undefined
            ? new ReadModelOverlay([ReadModelOverlayLayer.forBranch(branch)], forkPoint)
            : new ReadModelOverlay([ReadModelOverlayLayer.forBranch(branch, rehearsal), ReadModelOverlayLayer.forRehearsal(rehearsal)], undefined);
    }

    /** The name a read model collection or table of production has in a layer, nearest first. */
    apply(name: string, layer: number): string {
        const found = this.layers[layer];
        if (!found) throw new RangeError(`The overlay has no layer ${layer}`);
        return `${name}${readModelOverlaySeparator}${found.suffix}`;
    }

    /** Whether another overlay reads the same layers at the same fork point. */
    equals(other: ReadModelOverlay): boolean {
        return this.forkPoint === other.forkPoint && this.layers.length === other.layers.length &&
            this.layers.every((layer, index) => layer.equals(other.layers[index]!));
    }
}

/**
 * The marker, and version, Chronicle starts the canonical encoding of a composite key with. Chronicle keeps the same encoding
 * with each instance, so a removed instance with a composite key is matched on that encoding, never on its parts.
 */
export const compositeKeyPrefix = '~k1:';

/** Whether a canonical key Chronicle recorded is the encoding of a composite key. */
export function isCompositeKey(key: string): boolean {
    return key.startsWith(compositeKeyPrefix);
}
