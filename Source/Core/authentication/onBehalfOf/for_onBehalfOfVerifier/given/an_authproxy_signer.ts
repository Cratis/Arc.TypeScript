// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import { createHash, generateKeyPairSync, randomUUID, sign, type KeyObject } from 'node:crypto';
import type { Principal } from '../../../../identity/Principal.js';
import type { AuthenticationResult } from '../../../AuthenticationResult.js';
import type { OnBehalfOfOptions } from '../../OnBehalfOfOptions.js';

/** The principal an authentication established, if any. */
export const principalOf = (result: AuthenticationResult): Principal | undefined => 'principal' in result ? result.principal : undefined;

// An independent signer, written from the published wire contract (acting-on-behalf-of.md), with throwaway test-only keys.
export const issuer = 'https://authproxy.example.com';
export const audience = 'https://app.example.com';
export const keyId = 'authproxy-2026';
export const now = 1_700_000_000;
export const tenant = 'tenant-42';
export const method = 'POST';
export const path = '/api/tickets/close';

const pair = (bits = 2048) => generateKeyPairSync('rsa', { modulusLength: bits });
export const signingKey = pair();
export const unknownKey = pair();
export const publicKeyPem = (key: KeyObject = signingKey.publicKey): string => key.export({ type: 'spki', format: 'pem' }).toString();

const base64 = (value: unknown): string => Buffer.from(JSON.stringify(value)).toString('base64');
const base64Url = (bytes: Buffer): string => bytes.toString('base64url');
export const sha256 = (value: string): string => base64Url(createHash('sha256').update(value, 'utf8').digest());

export const representedPrincipal = base64({ identityProvider: 'aad', userId: 'user-id', userDetails: 'user@cratis.io',
    userRoles: ['customer-admin'], claims: [{ typ: 'department', val: 'support' }] });
export const actorPrincipal = (userId = 'support-person-id'): string => base64({ identityProvider: 'support-idp', userId,
    userDetails: 'support@cratis.io', userRoles: ['support'], claims: [{ typ: 'name', val: 'Support Person' }] });

export const options = (overrides: Partial<OnBehalfOfOptions> = {}): OnBehalfOfOptions =>
    ({ enabled: true, issuer, audience, signingKeys: [{ keyId, publicKeyPem: publicKeyPem() }], ...overrides });

/** The claims AuthProxy signs for a forward of the represented user by an actor. */
export function claimsFor(principal = representedPrincipal, actor = actorPrincipal(), actorSubject = 'support-person-id'): Record<string, unknown> {
    return { iss: issuer, aud: audience, iat: now, nbf: now, exp: now + 60, jti: randomUUID().replaceAll('-', ''), purpose: 'on-behalf-forward',
        sub: 'user-id', act: { sub: actorSubject, idp: 'aad' }, tenant, htm: method, htu: path,
        principal_hash: sha256(principal), actor_hash: sha256(actor) };
}

/** A compact RS256 JWS of the claims. */
export function signed(claims: Record<string, unknown>, header: Record<string, unknown> = {}, key: KeyObject = signingKey.privateKey): string {
    const encodedHeader = base64Url(Buffer.from(JSON.stringify({ alg: 'RS256', kid: keyId, typ: 'JWT', ...header })));
    const encodedPayload = base64Url(Buffer.from(JSON.stringify(claims)));
    const signature = sign('sha256', Buffer.from(`${encodedHeader}.${encodedPayload}`), key);
    return `${encodedHeader}.${encodedPayload}.${base64Url(signature)}`;
}

/** The EasyAuth headers of an on-behalf forward. */
export function forwardHeaders(assertion: string | undefined, actor: string | undefined = actorPrincipal(), extra: Record<string, string> = {}): Headers {
    const headers = new Headers({ 'x-ms-client-principal': representedPrincipal, 'x-ms-client-principal-id': 'user-id',
        'x-ms-client-principal-name': 'user@cratis.io', 'x-cratis-tenant-id': tenant, ...extra });
    if (actor !== undefined) headers.set('x-cratis-on-behalf-actor', actor);
    if (assertion !== undefined) headers.set('x-cratis-on-behalf-assertion', assertion);
    return headers;
}

export const forwardRequest = (headers: Headers, target = path, requestMethod = method): Request =>
    new Request(`http://app.internal${target}`, { method: requestMethod, headers });
