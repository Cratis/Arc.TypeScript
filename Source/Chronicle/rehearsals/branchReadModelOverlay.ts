// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import { createHash } from 'node:crypto';
import { ReadModelOverlay } from '@cratis/arc.core';
import type { IBranch } from '@cratis/chronicle/branches';

/** The origin of a branch started from production. */
export const mainOrigin = 'Main';

const base32 = 'abcdefghijklmnopqrstuvwxyz234567';
/** The number of characters in a branch suffix. */
const suffixLength = 10;
// Sentinel sequence numbers, such as unset, are not a position production can be read at.
const largestActualSequenceNumber = 18446744073709551612n;

/**
 * The suffix Chronicle names the data of a branch with: ten characters of lowercase base32 of the SHA-256 of its id, the way
 * Chronicle derives it. Chronicle's client does not expose it.
 */
export function branchSuffixFor(branchId: string): string {
    const hash = createHash('sha256').update(branchId, 'utf8').digest();
    let suffix = '';
    let buffer = 0;
    let bits = 0;
    for (const byte of hash) {
        buffer = ((buffer << 8) | byte) & 0xffff;
        bits += 8;
        while (bits >= 5 && suffix.length < suffixLength) {
            suffix += base32[(buffer >> (bits - 5)) & 31];
            bits -= 5;
        }
        if (suffix.length === suffixLength) break;
    }
    return suffix;
}

/**
 * The overlay that reads the read models of a branch on top of those of its origin: a branch of production reads production
 * as it was at the fork point; a branch of a rehearsal reads the rehearsal as it is now.
 */
export function branchReadModelOverlay(branch: IBranch): ReadModelOverlay {
    const suffix = branchSuffixFor(branch.id.value);
    if (branch.origin.toLowerCase() !== mainOrigin.toLowerCase()) return ReadModelOverlay.forBranch(suffix, branch.origin, undefined);
    const forkPoint = branch.forkPoint.value;
    return ReadModelOverlay.forBranch(suffix, undefined, forkPoint <= largestActualSequenceNumber ? forkPoint : undefined);
}
