// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import type { ForwardedIdentityEnvelope } from './ForwardedIdentityEnvelope.js';
import { ForwardedIdentityHeaders } from './ForwardedIdentityHeaders.js';

/** The bytes a forwarded identity envelope signs, and the covered header values they were built from. */
export interface ForwardedIdentityRequest {
    readonly bytes: Uint8Array<ArrayBuffer>;
    /** The covered headers by lowercase name, with their outer whitespace stripped. */
    readonly headers: ReadonlyMap<string, string>;
}

const canonicalPrefix = 'Cratis.AuthProxy.ForwardedIdentity.';
const maximumCanonicalBytes = 32_768;
const maximumHeaderBytes = 32_768;
const maximumCoveredHeaders = 64;
const encoder = new TextEncoder();
const token = /^[!#$%&'*+\-.^_`|~0-9A-Za-z]+$/;
const printable = /^[\x20-\x7e]*$/;

/** Whether a header carries a forwarded identity credential: the signature, a principal or an on-behalf header. */
export function isForwardedIdentityCredential(name: string): boolean {
    const lower = name.toLowerCase();
    return lower === ForwardedIdentityHeaders.signature || lower.startsWith(ForwardedIdentityHeaders.principal) ||
        lower.startsWith(ForwardedIdentityHeaders.onBehalfPrefix);
}

/** Whether a version covers a header: every identity header, the configured tenant header and, for v3, the rehearsal headers. */
export function isCoveredHeader(name: string, version: ForwardedIdentityEnvelope['version'], tenantHeader?: string): boolean {
    return name.startsWith(ForwardedIdentityHeaders.principal) || name.startsWith(ForwardedIdentityHeaders.onBehalfPrefix) ||
        (ForwardedIdentityHeaders.covered as readonly string[]).includes(name) ||
        (tenantHeader !== undefined && name === tenantHeader.toLowerCase()) ||
        (version === 'v3' && (ForwardedIdentityHeaders.rehearsal as readonly string[]).includes(name));
}

/**
 * The path as signed: the escaped path before `?`, with only the hex digits of percent escapes uppercased. It must start
 * with `/`, have valid escapes and hold no fragment, control or non-ASCII character. It is never decoded or normalized.
 */
export function canonicalForwardedPath(target: string): string | undefined {
    if (!target.startsWith('/') || [...target].some(character => character <= ' ' || character > '~' || character === '#')) return undefined;
    const path = target.split('?', 1)[0]!;
    if (/%(?![0-9A-Fa-f]{2})/.test(path)) return undefined;
    return path.replace(/%[0-9A-Fa-f]{2}/g, escape => escape.toUpperCase());
}

const frame = (value: string): string => `${encoder.encode(value).length}:${value}\n`;
// Only the outer HTTP optional whitespace, SP and HTAB, is stripped.
const trimOws = (value: string): string => value.replace(/^[ \t]+|[ \t]+$/g, '');

/**
 * Build the canonical bytes of a request for an envelope. A Fetch `Headers` joins the values of a repeated header with
 * a comma, so a repeated covered header no longer has the value that was signed and fails the MAC.
 * @returns undefined when the request cannot be canonicalized: an invalid method or path, too many or too large covered
 * headers, a value with a control or non-ASCII character, or a missing principal, principal id or principal name.
 */
export function canonicalizeForwardedIdentity(request: Request, audience: string, envelope: ForwardedIdentityEnvelope,
    tenantHeader?: string): ForwardedIdentityRequest | undefined {
    if (!token.test(request.method) || request.method !== request.method.toUpperCase()) return undefined;
    const url = new URL(request.url);
    const path = canonicalForwardedPath(url.pathname + url.search);
    if (path === undefined) return undefined;
    const headers = new Map<string, string>();
    for (const [name, value] of request.headers) {
        if (!isCoveredHeader(name, envelope.version, tenantHeader)) continue;
        if (headers.size === maximumCoveredHeaders || encoder.encode(value).length > maximumHeaderBytes) return undefined;
        const trimmed = trimOws(value);
        if (!token.test(name) || !printable.test(trimmed)) return undefined;
        headers.set(name, trimmed);
    }
    const required = [ForwardedIdentityHeaders.principal, ForwardedIdentityHeaders.principalId, ForwardedIdentityHeaders.principalName];
    if (required.some(name => !headers.get(name))) return undefined;
    const names = [...headers.keys()].sort();
    const text = `${canonicalPrefix}${envelope.version}\n` +
        [audience, envelope.keyId, envelope.timestampText, envelope.nonce, request.method, path, String(names.length)].map(frame).join('') +
        names.map(name => frame(name) + frame(headers.get(name)!)).join('');
    const bytes = encoder.encode(text);
    return bytes.length > maximumCanonicalBytes ? undefined : { bytes, headers };
}
