// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import type { NativeRequestTransport } from '../../http/NativeRequestTransport.js';
import type { ObservableQueryOptions } from '../ObservableQueryOptions.js';

// Validate the wire syntax before URL parsing can strip delimiters or apply IDNA mappings.
const originSyntax = /^https?:\/\/(?:[a-z0-9_-]+(?:\.[a-z0-9_-]+)*\.?|\[[0-9a-f:.]+\])(?::[0-9]+)?$/i;

export function normalizeInitialSseOrigin(origin: string): string | undefined {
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
    if (Array.isArray(policy) && policy.some(entry => entry.trim() === '*')) return true;
    const normalized = normalizeInitialSseOrigin(origin);
    if (!normalized) return false;
    const hosts = headerValues(request, transport, 'host');
    const scheme = (transport?.secure ?? (new URL(request.url).protocol === 'https:')) ? 'https' : 'http';
    if (hosts.length === 1 && normalizeInitialSseOrigin(`${scheme}://${hosts[0]!.trim()}`) === normalized) return true;
    if (typeof policy === 'function') return policy(normalized, request, transport);
    return policy?.some(entry => normalizeInitialSseOrigin(entry.trim()) === normalized) ?? false;
}
