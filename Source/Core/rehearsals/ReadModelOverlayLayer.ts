// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import { physicalRehearsalName } from './RehearsalName.js';

/** The character that joins a physical name and the suffix of a rehearsal or branch. */
export const readModelOverlaySeparator = '~';

/**
 * One layer of a {@link ReadModelOverlay}: a rehearsal, a branch of production or a branch of a rehearsal.
 *
 * The read models of every layer are in the namespace's read model database, named `{name}~{suffix}`. What a layer removed
 * is kept with its event store data, the way Chronicle lays it out: a rehearsal has an event store database of its own,
 * `{database}+es+{namespace}~{rehearsal}`, with nothing suffixed in it; a branch keeps suffixed collections and tables,
 * `{name}~{branch}`, in the event store database of its origin, production's or the rehearsal's.
 */
export class ReadModelOverlayLayer {
    /** The physical (lowercased) name of the rehearsal the layer belongs to; undefined for a branch of production. */
    readonly rehearsal?: string;
    /** The suffix of the branch, ten characters of lowercase base32; undefined for the rehearsal itself. */
    readonly branch?: string;
    /** The suffix the read models of the layer are named with: the rehearsal, the branch, or `{rehearsal}~{branch}`. */
    readonly suffix: string;

    /**
     * @param rehearsal - The physical (lowercased) name of the rehearsal; undefined for a branch of production.
     * @param branch - The suffix of the branch; undefined for the rehearsal itself.
     * @throws when neither a rehearsal nor a branch is given.
     */
    constructor(rehearsal: string | undefined, branch: string | undefined) {
        if (!rehearsal && !branch) throw new Error('A read model overlay layer needs a rehearsal, a branch or both');
        if (rehearsal) this.rehearsal = rehearsal;
        if (branch) this.branch = branch;
        this.suffix = !rehearsal ? branch! : !branch ? rehearsal : `${rehearsal}${readModelOverlaySeparator}${branch}`;
        Object.freeze(this);
    }

    /** The layer of a rehearsal. */
    static forRehearsal(rehearsal: string): ReadModelOverlayLayer {
        return new ReadModelOverlayLayer(physicalRehearsalName(rehearsal), undefined);
    }

    /** The layer of a branch, of production or of a rehearsal. */
    static forBranch(branch: string, rehearsal?: string): ReadModelOverlayLayer {
        return new ReadModelOverlayLayer(rehearsal === undefined ? undefined : physicalRehearsalName(rehearsal), branch);
    }

    /**
     * The namespace whose event store database holds the event store data of the layer: `{namespace}~{rehearsal}` for a
     * rehearsal and a branch of it, the namespace itself for a branch of production.
     */
    eventStoreNamespace(namespace: string): string {
        return this.rehearsal === undefined ? namespace : `${namespace}${readModelOverlaySeparator}${this.rehearsal}`;
    }

    /** The name a collection or table of the event store has for the layer: `{name}~{branch}` for a branch, the name itself for a rehearsal. */
    eventStoreName(name: string): string {
        return this.branch === undefined ? name : `${name}${readModelOverlaySeparator}${this.branch}`;
    }

    /** Whether another layer is the same. */
    equals(other: ReadModelOverlayLayer): boolean {
        return this.rehearsal === other.rehearsal && this.branch === other.branch;
    }

    toString(): string { return this.suffix; }
}
