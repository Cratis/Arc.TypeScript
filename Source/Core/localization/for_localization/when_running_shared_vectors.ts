// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import { readdirSync, readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import type { LocalizationOptions } from '../LocalizationOptions.js';
import { RequestLocalization } from '../RequestLocalization.js';

interface Vector extends LocalizationOptions {
    id: string;
    category: 'tag' | 'accept-language' | 'stream' | 'cookie' | 'response-headers';
    expect: string;
    tag?: string;
    transport?: string;
    hints?: string[];
    legacyHint?: string;
    header?: string;
    padHeaderToBytes?: number;
    query?: string;
    cookie?: string;
    cookieHeader?: string;
    initialHeaders?: Record<string, string>;
    expectHeaders?: Record<string, string | null>;
}

const directory = new URL('../../../../ContractTests/Localization/v1/', import.meta.url);
const vectors = readdirSync(directory).filter(file => file.endsWith('.json')).sort()
    .flatMap(file => JSON.parse(readFileSync(new URL(file, directory), 'utf8')) as Vector[]);
if (vectors.length === 0) throw new Error('No shared localization vectors loaded');

function requestFor(vector: Vector): Pick<Request, 'method' | 'url'> & { headers: Pick<Headers, 'get'> } {
    const isControl = vector.transport === 'sse-control' || vector.transport === 'sse-control-get';
    const url = new URL('https://arc.test/api/query');
    if (isControl) url.pathname = '/.cratis/queries/sse/subscribe';
    if (vector.transport === 'sse-hub') url.pathname = '/.cratis/queries/sse';
    for (const hint of vector.hints ?? (vector.legacyHint === undefined ? [] : [vector.legacyHint]))
        url.searchParams.append('_cratisUiCulture', hint);
    if (vector.query !== undefined) url.searchParams.set('ui-culture', vector.query);
    const headers = new Map<string, string>();
    if (vector.transport === 'sse' || isControl) headers.set('Accept', 'text/event-stream');
    if (vector.transport === 'upgrade-header-only') headers.set('Upgrade', 'websocket');
    if (vector.header !== undefined)
        headers.set('Accept-Language', vector.header.padEnd(vector.padHeaderToBytes ?? 0));
    if (vector.cookieHeader !== undefined || vector.cookie !== undefined)
        headers.set('Cookie', vector.cookieHeader ?? `.AspNetCore.Culture=${vector.cookie}`);
    return { url: url.href, method: vector.transport === 'sse-control' ? 'POST' : 'GET', headers: { get: key => headers.get(key) ?? null } };
}

it.each(vectors)('should honor localization vector $id', vector => {
    const localization = new RequestLocalization(vector);
    const selected = vector.category === 'tag'
        ? localization.policy.match(vector.tag!) ?? localization.policy.fallback
        : localization.select(requestFor(vector), vector.transport === 'ws');
    expect(selected).toBe(vector.expect);
    if (vector.category !== 'response-headers') return;
    const headers = new Headers(vector.initialHeaders);
    localization.applyHeaders(headers, selected);
    for (const [key, value] of Object.entries(vector.expectHeaders ?? {})) expect(headers.get(key)).toBe(value);
});
