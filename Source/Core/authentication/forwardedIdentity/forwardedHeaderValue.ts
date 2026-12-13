// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.

/**
 * Decode a forwarded header value that may use the RFC 8187 extended form, `UTF-8''<percent-encoded>`.
 * @returns the value itself when it is not in the extended form, or undefined when the extended form is invalid.
 */
export function decodeForwardedHeaderValue(value: string): string | undefined {
    if (value.length < 7 || value.slice(0, 7).toLowerCase() !== "utf-8''") return value;
    const encoded = value.slice(7);
    const bytes: number[] = [];
    for (let index = 0; index < encoded.length; index++) {
        if (encoded[index] === '%') {
            const escape = encoded.slice(index + 1, index + 3);
            if (!/^[0-9A-Fa-f]{2}$/.test(escape)) return undefined;
            bytes.push(parseInt(escape, 16));
            index += 2;
        } else if (encoded.charCodeAt(index) < 0x80) bytes.push(encoded.charCodeAt(index));
        else return undefined;
    }
    try { return new TextDecoder('utf-8', { fatal: true }).decode(new Uint8Array(bytes)); }
    catch { return undefined; }
}
