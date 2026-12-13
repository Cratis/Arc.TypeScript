// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.

const maximumInt64 = 9_223_372_036_854_775_807n;
const minimumInt64 = -9_223_372_036_854_775_808n;
const utf8 = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });
// .NET's char.IsWhiteSpace, which string.IsNullOrWhiteSpace uses.
const whiteSpace = /^[\t\n\v\f\r \u0085\u00a0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000]*$/;

/** @internal Decode the canonical, unpadded base64url spelling of exactly `size` bytes; undefined when it is not one. */
export function decodeBase64UrlExact(value: string, size: number): Buffer | undefined {
    if (!/^[A-Za-z0-9_-]+$/.test(value) || value.length !== Math.floor((size * 8 + 5) / 6)) return undefined;
    const bytes = Buffer.from(value, 'base64url');
    return bytes.length === size && bytes.toString('base64url') === value ? bytes : undefined;
}

/** @internal Parse canonical unsigned decimal text within a signed 64-bit integer: digits only, no leading zero. */
export function unsignedDecimal(value: string): bigint | undefined {
    if (!/^(0|[1-9][0-9]{0,18})$/.test(value)) return undefined;
    const number = BigInt(value);
    return number <= maximumInt64 ? number : undefined;
}

/** @internal Parse a canonical signed 64-bit NumericDate: no `+`, no leading zero, no `-0`. */
export function numericDate(value: string): bigint | undefined {
    if (!/^-?(0|[1-9][0-9]{0,18})$/.test(value) || value === '-0') return undefined;
    const number = BigInt(value);
    return number <= maximumInt64 && number >= minimumInt64 ? number : undefined;
}

/** @internal Whether a value is null, empty or white space, as .NET's `string.IsNullOrWhiteSpace` decides. */
export const isBlank = (value: unknown): boolean => typeof value !== 'string' || whiteSpace.test(value);

/**
 * @internal Decode standard base64, as .NET's `Convert.FromBase64String` does, then strict UTF-8 and strict JSON.
 * @throws when any of the three is invalid.
 */
export function decodeBase64Json(value: string): { readonly json: string; readonly value: unknown } {
    const compact = value.replace(/[\t\n\r ]/g, '');
    if (compact.length % 4 !== 0 || !/^[A-Za-z0-9+/]*={0,2}$/.test(compact)) throw new Error('Invalid base64');
    const json = utf8.decode(Buffer.from(compact, 'base64'));
    return { json, value: JSON.parse(json) as unknown };
}

/** @internal Whether a value is a JSON object, not an array or null. */
export const isJsonObject = (value: unknown): value is Record<string, unknown> =>
    value !== null && typeof value === 'object' && !Array.isArray(value);

/** @internal Count the members of the outermost JSON object of valid JSON text, repeated names included. */
export function topLevelMemberCount(json: string): number {
    let depth = 0;
    let members = 0;
    let inString = false;
    for (let index = 0; index < json.length; index++) {
        const character = json[index];
        if (inString) {
            if (character === '\\') index++;
            else if (character === '"') inString = false;
        } else if (character === '"') inString = true;
        else if (character === '{' || character === '[') depth++;
        else if (character === '}' || character === ']') depth--;
        else if (character === ':' && depth === 1) members++;
    }
    return members;
}
