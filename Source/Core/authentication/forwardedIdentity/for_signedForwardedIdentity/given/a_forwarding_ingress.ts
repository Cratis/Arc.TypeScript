// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import { createHmac } from 'node:crypto';
import type { AuthenticationHandler } from '../../../AuthenticationHandler.js';
import { ForwardedIdentityReplayCache } from '../../ForwardedIdentityReplayCache.js';
import { signedForwardedIdentity } from '../../signedForwardedIdentity.js';

// An independent signer, written from the published wire contract, with its public test-only interoperability material.
export const vectorKey = Buffer.from('000102030405060708090a0b0c0d0e0f101112131415161718191a1b1c1d1e1f', 'hex');
export const vectorTime = 1_700_000_000;
export const vectorPrincipal = Buffer.from('{"identityProvider":"aad","userId":"u","userDetails":"n","userRoles":[],"claims":[]}').toString('base64');
export const vectorOverrides = 'v1.0123456789abcdef.AQ';
export const nonce = (byte: number): string => Buffer.alloc(32, byte).toString('base64url');
export const identity = (extra: Record<string, string> = {}): Record<string, string> => ({
    'x-ms-client-principal': vectorPrincipal, 'x-ms-client-principal-id': 'u', 'x-ms-client-principal-name': 'n', ...extra });
export const rehearsal = { 'x-cratis-rehearsal': 'Staging', 'x-cratis-availability-overrides': vectorOverrides,
    'x-cratis-availability-override-permission': 'narrow' };

export interface Signing {
    readonly version?: 'v1' | 'v3';
    readonly audience?: string;
    readonly keyId?: string;
    readonly key?: Buffer;
    readonly timestamp?: number;
    readonly nonce?: string;
    readonly method?: string;
    /** The target the signature is computed for; the path before `?` is signed. */
    readonly target?: string;
    /** The headers the signature covers, by lowercase name. */
    readonly headers?: Record<string, string>;
}

/** The canonical text a signer signs. */
export function canonical(signing: Signing = {}): string {
    const frame = (value: string) => `${Buffer.byteLength(value)}:${value}\n`;
    const headers = signing.headers ?? identity();
    const names = Object.keys(headers).sort();
    const path = (signing.target ?? '/base/a%2fb?x=1').split('?')[0]!.replace(/%[0-9a-fA-F]{2}/g, escape => escape.toUpperCase());
    return `Cratis.AuthProxy.ForwardedIdentity.${signing.version ?? 'v1'}\n` +
        [signing.audience ?? 'arc-test', signing.keyId ?? 'k1', String(signing.timestamp ?? vectorTime), signing.nonce ?? nonce(0),
            signing.method ?? 'POST', path, String(names.length)].map(frame).join('') +
        names.map(name => frame(name) + frame(headers[name]!)).join('');
}

/** The envelope a signer sends. */
export function envelope(signing: Signing = {}): string {
    const mac = createHmac('sha256', signing.key ?? vectorKey).update(canonical(signing), 'utf8').digest('base64url');
    return `${signing.version ?? 'v1'}.${signing.keyId ?? 'k1'}.${signing.timestamp ?? vectorTime}.${signing.nonce ?? nonce(0)}.${mac}`;
}

/** A signed request: the signature is computed for `signing`, the request is sent with `sent` (defaulting to the same). */
export function signedRequest(signing: Signing = {}, sent: { target?: string; method?: string; headers?: Record<string, string>; signature?: string | null } = {}): Request {
    const headers = new Headers(sent.headers ?? signing.headers ?? identity());
    const signature = sent.signature === undefined ? envelope(signing) : sent.signature;
    if (signature !== null) headers.set('x-cratis-forwarded-identity-signature', signature);
    return new Request(`https://backend.example${sent.target ?? signing.target ?? '/base/a%2fb?x=1'}`, { method: sent.method ?? signing.method ?? 'POST', headers });
}

/** A verifier for the interoperability audience and key, with its own replay memory, at the vector's time. */
export function a_verifier(time = vectorTime, replays = new ForwardedIdentityReplayCache()): AuthenticationHandler {
    return signedForwardedIdentity({ enabled: true, audience: 'arc-test', keys: [{ keyId: 'k1', secretBase64: vectorKey.toString('base64') }] },
        { now: () => time, replays });
}
