// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import { createHash, generateKeyPairSync, sign } from 'node:crypto';
import type { AuthenticationHandler } from '../../../AuthenticationHandler.js';
import { bindRequestTransport } from '../../../../http/requestTransport.js';
import { ForwardedIdentityHopAdmission } from '../../hop/ForwardedIdentityHopAdmission.js';
import type { ForwardedIdentityOptions } from '../../ForwardedIdentityOptions.js';
import { signedForwardedIdentity, type ForwardedIdentityVerifierSettings } from '../../signedForwardedIdentity.js';
import type { ForwardedIdentityPersonDirectory } from '../../v2/ForwardedIdentityPersonDirectory.js';
import type { ForwardedIdentityV2Options } from '../../v2/ForwardedIdentityV2Options.js';

// An independent ES256 signer, written from the published v2 wire contract, with a throwaway key per run.
const keys = generateKeyPairSync('ec', { namedCurve: 'P-256' });
export const publicKeyPem = keys.publicKey.export({ type: 'spki', format: 'pem' }) as string;
export const v2Time = 1_700_000_000;
export const subject = '8b167ad2-0f89-4c78-9d42-6d4580495d32';
export const actorSubject = 'agent-7';
export const realmIssuer = 'https://identity.example.test';
export const nonce = (byte: number): string => Buffer.alloc(16, byte).toString('base64url');
export const base64 = (value: unknown): string => Buffer.from(JSON.stringify(value)).toString('base64');
export const principal = base64({ identityProvider: 'https://login.example.test', userId: subject, userDetails: 'Test User', userRoles: ['user'], claims: [] });

/** The headers AuthProxy forwards for a person's direct browser session. */
export const browserSession = (extra: Record<string, string> = {}): Record<string, string> => ({
    'x-ms-client-principal': principal, 'x-ms-client-principal-id': subject, 'x-ms-client-principal-name': 'Test User',
    'x-cratis-credential-kind': 'browser-session', 'x-cratis-credential-id': 'credential-test', 'x-cratis-issuer': realmIssuer,
    'x-cratis-subject': subject, 'x-cratis-idp': 'https://login.example.test', 'x-cratis-auth-time': '1699999900', 'x-cratis-acr': 'basic',
    'x-cratis-sender-binding': 'none', 'x-cratis-tenant-id': 'tenant-test', ...extra
});

export interface V2Signing {
    readonly audience?: string;
    readonly keyId?: string;
    readonly timestamp?: number;
    readonly nonce?: string;
    readonly method?: string;
    readonly target?: string;
    /** The covered headers, by lowercase name. */
    readonly headers?: Record<string, string>;
}

/** The envelope a v2 signer sends. */
export function v2Envelope(signing: V2Signing = {}): string {
    const frame = (value: string) => `${Buffer.byteLength(value)}:${value}\n`;
    const headers = signing.headers ?? browserSession();
    // The signer covers the principal and on-behalf families, the exact covered names and the tenant header, nothing else.
    const covered = ['x-cratis-token-client-id', 'x-cratis-token-scope', 'x-cratis-tenant-id', 'tenant-id', 'x-cratis-microservice', 'service-id',
        'x-cratis-credential-kind', 'x-cratis-credential-id', 'x-cratis-issuer', 'x-cratis-subject', 'x-cratis-idp', 'x-cratis-auth-time',
        'x-cratis-acr', 'x-cratis-amr', 'x-cratis-act', 'x-cratis-grant-id', 'x-cratis-policy-epoch', 'x-cratis-sender-binding',
        'x-cratis-forwarded-token-sha256'];
    const names = Object.keys(headers).filter(name => name.startsWith('x-ms-client-principal') || name.startsWith('x-cratis-on-behalf') ||
        covered.includes(name)).sort();
    const path = (signing.target ?? '/api/orders?x=1').split('?')[0]!.replace(/%[0-9a-fA-F]{2}/g, escape => escape.toUpperCase());
    const keyId = signing.keyId ?? 'k1';
    const timestamp = String(signing.timestamp ?? v2Time);
    const nonceText = signing.nonce ?? nonce(0);
    const text = 'Cratis.AuthProxy.ForwardedIdentity.v2\n' +
        [signing.audience ?? 'orders-api', keyId, timestamp, nonceText, signing.method ?? 'POST', path, String(names.length)].map(frame).join('') +
        names.map(name => frame(name) + frame(headers[name]!)).join('');
    const signature = sign('sha256', Buffer.from(text, 'utf8'), { key: keys.privateKey, dsaEncoding: 'ieee-p1363' }).toString('base64url');
    return `v2.${keyId}.${timestamp}.${nonceText}.${signature}`;
}

/** The SHA-256 a v2 envelope binds a forwarded bearer token with. */
export const tokenHash = (token: string): string => createHash('sha256').update(token).digest('base64url');

export interface Sent {
    readonly target?: string;
    readonly method?: string;
    /** Every header occurrence as received, besides the signature. */
    readonly headers?: readonly (readonly [string, string])[];
    readonly signature?: string | null;
    readonly hop?: ForwardedIdentityHopAdmission;
}

/** A request as a host receives it: the Fetch request, and the raw header occurrences bound as its transport. */
export function v2Request(signing: V2Signing = {}, sent: Sent = {}): Request {
    const occurrences = [...sent.headers ?? Object.entries(signing.headers ?? browserSession())];
    const signature = sent.signature === undefined ? v2Envelope(signing) : sent.signature;
    if (signature !== null) occurrences.push(['x-cratis-forwarded-identity-signature', signature]);
    const headers = new Headers();
    for (const [name, value] of occurrences) headers.append(name, value);
    const target = sent.target ?? signing.target ?? '/api/orders?x=1';
    const request = new Request(`https://backend.example${target}`, { method: sent.method ?? signing.method ?? 'POST', headers });
    const admission = sent.hop ?? ForwardedIdentityHopAdmission.Authenticated;
    bindRequestTransport(request, { rawHeaders: occurrences.flat(), rawTarget: target }, { admit: () => admission, report: () => undefined });
    return request;
}

/** The persisted person the signer's subject is linked to. */
export const person = 'person-test';

/** A person directory that links only the signer's account. */
export const personDirectory: ForwardedIdentityPersonDirectory = account =>
    account.issuer === realmIssuer && account.subject === subject ? person : undefined;

/** The v2 options of the signer's audience, key and realm issuer, with a process-local nonce store of its own. */
export const v2Options = (extra: Partial<ForwardedIdentityV2Options> = {}): ForwardedIdentityV2Options => ({
    audience: 'orders-api', realmIssuer, keys: [{ keyId: 'k1', publicKeyPem }], nonceStore: 'process-local', personDirectory, ...extra
});

/** A v2-only verifier at the signer's time. */
export function a_v2_verifier(options: Partial<ForwardedIdentityOptions> = {}, settings: ForwardedIdentityVerifierSettings = {}): AuthenticationHandler {
    return signedForwardedIdentity({ enabled: true, clientCertificate: { required: true }, v2: v2Options(), ...options },
        { now: () => v2Time, tenantHeader: 'x-cratis-tenant-id', ...settings });
}
