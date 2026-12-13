// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import { rejectV2 } from './ForwardedIdentityV2Rejected.js';
import { decodeBase64UrlExact, unsignedDecimal } from './wireValues.js';

/** @internal The strictly parsed `v2.<kid>.<ts>.<nonce>.<sig>` envelope; never log it. */
export interface ForwardedIdentityV2Envelope {
    /** The five wire components exactly as sent, framed into the canonical bytes. */
    readonly parts: readonly [string, string, string, string, string];
    readonly keyId: string;
    /** Unix seconds. */
    readonly timestamp: bigint;
    /** The nonce exactly as sent: 22 characters of unpadded base64url of 16 bytes. */
    readonly nonce: string;
    /** The 64 byte IEEE P1363 `r || s` ES256 signature. */
    readonly signature: Buffer;
}

/** @internal Whether a key id is valid: 1 to 64 of `A-Z`, `a-z`, `0-9`, `_` and `-`. */
export const isForwardedIdentityV2KeyId = (value: unknown): value is string => typeof value === 'string' && /^[A-Za-z0-9_-]{1,64}$/.test(value);

/** @internal Parse the strict envelope grammar without accepting an alternate encoding. */
export function parseForwardedIdentityV2Envelope(text: string): ForwardedIdentityV2Envelope {
    if (text.length === 0 || text.length > 256 || !/^[\x21-\x7e]+$/.test(text)) rejectV2('format');
    const parts = text.split('.');
    if (parts.length !== 5) rejectV2('format');
    const [version, keyId, timestampText, nonce, signatureText] = parts as [string, string, string, string, string];
    if (version !== 'v2') rejectV2('version');
    const timestamp = unsignedDecimal(timestampText);
    if (!isForwardedIdentityV2KeyId(keyId) || timestamp === undefined) rejectV2('format');
    if (decodeBase64UrlExact(nonce, 16) === undefined) rejectV2('format');
    const signature = decodeBase64UrlExact(signatureText, 64) ?? rejectV2('format');
    return { parts: [version, keyId, timestampText, nonce, signatureText], keyId, timestamp, nonce, signature };
}
