// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.

/** The parsed `x-cratis-forwarded-identity-signature` value. */
export interface ForwardedIdentityEnvelope {
    /** `v1` covers identity; `v3` also covers the rehearsal, the availability overrides and their permission. */
    readonly version: 'v1' | 'v3';
    readonly keyId: string;
    /** The timestamp exactly as sent, framed into the canonical bytes. */
    readonly timestampText: string;
    /** Unix seconds. */
    readonly timestamp: number;
    /** The nonce exactly as sent: unpadded base64url of 32 bytes. */
    readonly nonce: string;
    /** The 32 byte HMAC-SHA256. */
    readonly mac: Uint8Array<ArrayBuffer>;
}

const maximumTimestamp = 9_223_372_036_854_775_807n;

/** Whether a key id is valid: 1 to 64 of `A-Z`, `a-z`, `0-9`, `_` and `-`. */
export const isForwardedIdentityKeyId = (value: unknown): value is string => typeof value === 'string' && /^[A-Za-z0-9_-]{1,64}$/.test(value);

/** Decode the canonical unpadded base64url spelling of exactly 32 bytes. */
export function decode32(text: string): Uint8Array<ArrayBuffer> | undefined {
    if (text.length !== 43 || !/^[A-Za-z0-9_-]+$/.test(text)) return undefined;
    const binary = atob(text.replaceAll('-', '+').replaceAll('_', '/') + '=');
    const bytes = Uint8Array.from(binary, character => character.charCodeAt(0));
    const canonical = btoa(binary).replace(/=+$/, '').replaceAll('+', '-').replaceAll('/', '_');
    return bytes.length === 32 && canonical === text ? bytes : undefined;
}

/** Parse an envelope: at most 256 ASCII bytes, five components, no padding, no unknown version. */
export function parseForwardedIdentityEnvelope(value: string): ForwardedIdentityEnvelope | undefined {
    if (!/^[\x20-\x7e]{1,256}$/.test(value)) return undefined;
    const parts = value.split('.');
    if (parts.length !== 5) return undefined;
    const [version, keyId, timestampText, nonce, macText] = parts as [string, string, string, string, string];
    if ((version !== 'v1' && version !== 'v3') || !isForwardedIdentityKeyId(keyId)) return undefined;
    if (!/^(0|[1-9][0-9]{0,18})$/.test(timestampText) || BigInt(timestampText) > maximumTimestamp) return undefined;
    const mac = decode32(macText);
    if (decode32(nonce) === undefined || mac === undefined) return undefined;
    return { version, keyId, timestampText, timestamp: Number(timestampText), nonce, mac };
}
