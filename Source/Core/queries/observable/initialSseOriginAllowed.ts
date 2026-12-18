// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import type { NativeRequestTransport } from '../../http/NativeRequestTransport.js';
import type { ObservableQueryOptions } from '../ObservableQueryOptions.js';

// Validate the wire syntax before URL parsing can strip delimiters or apply IDNA mappings.
const originSyntax = /^https?:\/\/(?:[a-z0-9_-]+(?:\.[a-z0-9_-]+)*\.?|\[[0-9a-f:.]+\])(?::[0-9]+)?$/i;

function normalizeInitialSseOrigin(origin: string): string | undefined {
    if (!originSyntax.test(origin) || /\s/.test(origin)) return undefined;
    try { return new URL(origin).origin; }
    catch { return undefined; }
}

function headerValues(request: Request, transport: NativeRequestTransport | undefined, name: string): string[] {
    if (transport?.rawHeaders) {
        const values: string[] = [];
        for (let index = 0; index + 1 < transport.rawHeaders.length; index += 2) {
            if (transport.rawHeaders[index]!.toLowerCase() === name) values.push(transport.rawHeaders[index + 1]!);
        }
        return values;
    }
    const value = request.headers.get(name);
    return value === null ? [] : [value];
}

/** Credentialed GETs are not preflighted. Trust only a single Origin and never consult forwarded headers. */
export async function initialSseOriginAllowed(request: Request, transport: NativeRequestTransport | undefined,
    policy: ObservableQueryOptions['allowedOrigins']): Promise<boolean> {
    const origins = headerValues(request, transport, 'origin');
    if (!origins.length) return !headerValues(request, transport, 'sec-fetch-site').some(value =>
        value.split(',').some(token => token.trim().toLowerCase() === 'cross-site'));
    const origin = origins[0]!.trim();
    if (origins.length !== 1 || !origin || /[,\s]/.test(origin)) return false;
    const normalized = normalizeInitialSseOrigin(origin);
    if (!normalized) return false;
    const hosts = headerValues(request, transport, 'host');
    const url = new URL(request.url);
    const scheme = (transport?.secure ?? (url.protocol === 'https:')) ? 'https' : 'http';
    const authority = transport?.authority ?? (hosts.length === 1 ? hosts[0]!.trim()
        : hosts.length === 0 && !transport?.rawHeaders ? url.host : undefined);
    if (authority && normalizeInitialSseOrigin(`${scheme}://${authority}`) === normalized) return true;
    if (typeof policy === 'function') return policy(normalized, request, transport);
    return policy?.includes(normalized) ?? false;
}
