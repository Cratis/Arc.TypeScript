// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import { isCoveredByForwardedIdentityV2 } from './ForwardedIdentityV2Headers.js';
import type { ForwardedIdentityV2Request } from './ForwardedIdentityV2Request.js';
import { rejectV2 } from './ForwardedIdentityV2Rejected.js';

/** @internal The bytes a v2 envelope signs, and the covered headers by lowercase name. */
export interface ForwardedIdentityV2Canonical {
    readonly bytes: Buffer;
    readonly headers: ReadonlyMap<string, string>;
}

const domain = 'Cratis.AuthProxy.ForwardedIdentity.v2\n';
const maximumBytes = 32_768;
const maximumHeaders = 64;
const token = /^[!#$%&'*+\-.^_`|~0-9A-Za-z]+$/;
const audience = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/;
const principalHeaders = ['x-ms-client-principal', 'x-ms-client-principal-id', 'x-ms-client-principal-name'];

/** @internal The path as signed: the raw target before `?`, with only the hex digits of percent escapes uppercased. */
export function canonicalForwardedIdentityV2Path(target: string): string {
    if (!target.startsWith('/') || !/^[\x21-\x7e]+$/.test(target) || target.includes('#')) rejectV2('request');
    const query = target.indexOf('?');
    const path = query < 0 ? target : target.slice(0, query);
    if (/%(?![0-9A-Fa-f]{2})/.test(path)) rejectV2('request');
    return path.replace(/%[0-9A-Fa-f]{2}/g, escape => escape.toUpperCase());
}

function coveredHeaders(request: ForwardedIdentityV2Request, tenantHeader?: string): Map<string, string> {
    const headers = new Map<string, string>();
    for (const header of request.headers) {
        if (!isCoveredByForwardedIdentityV2(header.name, tenantHeader)) continue;
        if (!token.test(header.name)) rejectV2('headers');
        const name = header.name.toLowerCase();
        // Only the outer HTTP optional whitespace, SP and HTAB, is stripped; nothing is decoded.
        const value = header.value.replace(/^[ \t]+|[ \t]+$/g, '');
        if (!/^[\x20-\x7e]*$/.test(value) || headers.has(name)) rejectV2('headers');
        headers.set(name, value);
    }
    if (headers.size > maximumHeaders) rejectV2('bounds');
    if (principalHeaders.some(name => !headers.get(name))) rejectV2('headers');
    return headers;
}

/**
 * @internal Build the bounded, length-framed v2 signing input from the configured audience, the envelope and the snapshot.
 * The frames are those of v1 under the v2 domain separator; the canonical bytes never exceed 32 KiB.
 */
export function canonicalizeForwardedIdentityV2(configuredAudience: string, request: ForwardedIdentityV2Request,
    parts: readonly string[], tenantHeader?: string): ForwardedIdentityV2Canonical {
    if (configuredAudience.length > 64 || !audience.test(configuredAudience)) rejectV2('request');
    if (!/^[!#$%&'*+\-.^_`|~0-9A-Z]+$/.test(request.method)) rejectV2('request');
    const path = canonicalForwardedIdentityV2Path(request.rawTarget);
    const headers = coveredHeaders(request, tenantHeader);
    const chunks: Buffer[] = [Buffer.from(domain, 'utf8')];
    let length = chunks[0]!.length;
    const frame = (value: string): void => {
        const bytes = Buffer.from(value, 'utf8');
        const framed = Buffer.concat([Buffer.from(`${bytes.length}:`, 'ascii'), bytes, Buffer.from('\n', 'ascii')]);
        length += framed.length;
        if (length > maximumBytes) rejectV2('bounds');
        chunks.push(framed);
    };
    for (const value of [configuredAudience, parts[1]!, parts[2]!, parts[3]!, request.method, path, String(headers.size)]) frame(value);
    // Ordinal order of the lowercase names, as the producer sorts them.
    for (const name of [...headers.keys()].sort((left, right) => left < right ? -1 : left > right ? 1 : 0)) {
        frame(name);
        frame(headers.get(name)!);
    }
    return { bytes: Buffer.concat(chunks), headers };
}
