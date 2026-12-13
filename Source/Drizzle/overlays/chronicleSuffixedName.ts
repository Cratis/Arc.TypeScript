// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import { createHash } from 'node:crypto';
import { DrizzleDialect } from '../DrizzleDialect.js';

const limitOf = (dialect: DrizzleDialect): number => dialect === DrizzleDialect.PostgreSQL ? 63 : 128;
const sizeOf = (name: string, dialect: DrizzleDialect): number =>
    dialect === DrizzleDialect.PostgreSQL ? Buffer.byteLength(name, 'utf8') : name.length;

/**
 * The name Chronicle gives a table or database of a rehearsal or branch: the production name followed by `~` and the
 * suffix. A name that does not fit the database's limit (63 bytes for PostgreSQL, 128 characters otherwise) is clipped and
 * keeps the first 16 hex digits of the SHA-256 of the full name before the suffix, `{clipped}~{hash}~{suffix}`, as Chronicle
 * shortens it.
 * @param name - The name production has.
 * @param suffix - The suffix of the rehearsal or branch.
 * @param dialect - The SQL dialect, whose limit applies.
 */
export function chronicleSuffixedName(name: string, suffix: string, dialect: DrizzleDialect): string {
    const suffixed = `${name}~${suffix}`;
    const limit = limitOf(dialect);
    if (sizeOf(suffixed, dialect) <= limit) return suffixed;
    const tail = `~${createHash('sha256').update(suffixed, 'utf8').digest('hex').slice(0, 16)}~${suffix}`;
    let clipped = '';
    for (const character of name) {
        // Count UTF-16 code units for the 128 character limit, as Chronicle on .NET does.
        if (sizeOf(clipped + character, dialect) > limit - sizeOf(tail, dialect)) break;
        clipped += character;
    }
    return `${clipped}${tail}`;
}
