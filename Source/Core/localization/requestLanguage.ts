// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import { quality, trimOws } from './acceptLanguage.js';

export const uiLanguageHint = '_cratisUiCulture';

export function singleQueryValue(url: URL, key: string): string {
    if (url.search.length > 8193 || /;|%(?![0-9a-f]{2})/i.test(url.search)) return '';
    let value: string | undefined;
    for (const [name, item] of url.searchParams) {
        if (name.toLowerCase() !== key.toLowerCase()) continue;
        if (value !== undefined) return '';
        value = item;
    }
    return value ?? '';
}

export function cultureCookie(header: string): string {
    let value: string | undefined;
    for (const part of header.split(/[;,]/)) {
        const separator = part.indexOf('=');
        if (separator < 0 || part.slice(0, separator).trim().toLowerCase() !== '.aspnetcore.culture') continue;
        if (value !== undefined) return '';
        value = part.slice(separator + 1).trim();
    }
    if (!value) return '';
    if (value.startsWith('"') && value.endsWith('"')) value = value.slice(1, -1);
    try { value = decodeURIComponent(value); }
    catch { return ''; }
    const parsed = /^c=([^|="]*)\|uic=([^|="]*)$/.exec(value);
    return parsed?.[2] || parsed?.[1] || '';
}

export function isLanguageHandshake(method: string, path: string, accept: string, webSocket: boolean): boolean {
    path = path.toLowerCase();
    if (method !== 'GET' || path === '/.cratis/queries/sse/subscribe' || path === '/.cratis/queries/sse/unsubscribe') return false;
    return webSocket || path === '/.cratis/queries/sse' || accept.split(',').some(acceptsEventStream);
}

function acceptsEventStream(range: string): boolean {
    const [media, ...parameters] = range.split(';').map(trimOws);
    if (media?.toLowerCase() !== 'text/event-stream') return false;
    let weight = 1;
    const names = new Set<string>();
    for (const parameter of parameters) {
        if (!parameter) continue;
        const pair = /^([!#$%&'*+.^_`|~\w-]+)[ \t]*=[ \t]*("[^"\r\n]*"|[!#$%&'*+.^_`|~\w-]+)$/.exec(parameter);
        if (!pair) return false;
        const name = pair[1]!.toLowerCase();
        if (names.has(name)) return false;
        names.add(name);
        if (name === 'q') weight = quality(`q=${pair[2]!.replace(/^"|"$/g, '')}`);
    }
    return weight > 0;
}
