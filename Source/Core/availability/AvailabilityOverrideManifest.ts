// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.

/** The prefix of an audience entry. */
export const audienceEntryPrefix = 'audience:';

/** The prefix of a part path entry. */
export const partEntryPrefix = 'part:';

/** The ordered entries availability overrides are encoded against, and their version. */
export interface AvailabilityOverrideManifest {
    /** The declared audiences sorted ordinally and prefixed `audience:`, then the part paths sorted ordinally and prefixed `part:`. */
    readonly entries: readonly string[];
    /** The first 16 lowercase hex characters of SHA-256 over the UTF-8 entries joined with `\n`. */
    readonly version: string;
}

// Ordinal: by UTF-16 code unit, never by locale.
const ordinal = (values: Iterable<string>): string[] => [...new Set(values)].sort((a, b) => a < b ? -1 : a > b ? 1 : 0);

/** Build the manifest of the declared audiences and the part paths. Uses Web Crypto, so it runs on every Fetch runtime. */
export async function createAvailabilityOverrideManifest(audiences: Iterable<string>, partPaths: Iterable<string>): Promise<AvailabilityOverrideManifest> {
    const entries = [...ordinal(audiences).map(_ => audienceEntryPrefix + _), ...ordinal(partPaths).map(_ => partEntryPrefix + _)];
    const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(entries.join('\n'))));
    const version = [...digest.subarray(0, 8)].map(byte => byte.toString(16).padStart(2, '0')).join('');
    return Object.freeze({ entries: Object.freeze(entries), version });
}
