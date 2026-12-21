// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import { utf8Bytes } from '../../http/utf8Bytes.js';
import type { InitialSseSubscription } from './InitialSseSubscription.js';
import { parseHubQueryId, parseHubRevision } from './parseHubControl.js';
import type { HubRequest } from './HubRequest.js';
import { parseHubRequest } from './parseHubRequest.js';

const maxEncodedBytes = 4 * 1024;
const utf8 = new TextDecoder('utf-8', { fatal: true });

function decodeBase64Url(encoded: string): Uint8Array | undefined {
    const token = encoded.replace(/={1,2}$/, '');
    if (!token || /[^A-Za-z0-9_-]/.test(token) || token.length % 4 === 1) return undefined;
    const base64 = token.replace(/-/g, '+').replace(/_/g, '/');
    const padded = base64.padEnd(Math.ceil(base64.length / 4) * 4, '=');
    if (encoded.length !== token.length && encoded.length !== padded.length) return undefined;
    const decoded = atob(padded);
    if (btoa(decoded) !== padded) return undefined; // Reject nonzero padding bits.
    return Uint8Array.from(decoded, byte => byte.charCodeAt(0));
}

/** Decode bounded UTF-8 JSON without logging the URL's subscription arguments. */
export function readInitialSseSubscription(values: string[], guarded: (request: unknown) => readonly string[] | undefined = () => undefined):
    InitialSseSubscription | 400 | 414 {
    if (values.some(value => value.length > maxEncodedBytes || utf8Bytes(value) > maxEncodedBytes)) return 414;
    if (values.length !== 1) return 400;
    try {
        const bytes = decodeBase64Url(values[0]!);
        if (!bytes) return 400;
        const payload: unknown = JSON.parse(utf8.decode(bytes));
        if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return 400;
        const raw = payload as Record<string, unknown>;
        const queryId = parseHubQueryId(raw.queryId);
        const revision = parseHubRevision(raw);
        // The identity of the caller is not known yet, so a guarded query's payload is validated after it is.
        const ignored = guarded(raw.request);
        if (ignored) {
            try { return { queryId, revision, request: parseHubRequest(raw.request, ignored) }; }
            catch { return { queryId, revision, request: raw.request as HubRequest, unvalidated: true }; }
        }
        return { queryId, revision, request: parseHubRequest(raw.request) };
    } catch { return 400; }
}
