// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import { LanguagePolicy } from './LanguagePolicy.js';
import type { LocalizationOptions, LocalizationProvider } from './LocalizationOptions.js';
import { cultureCookie, isLanguageHandshake, singleQueryValue, uiLanguageHint } from './requestLanguage.js';

/** A host-local policy that snapshots configuration at startup. */
export class RequestLocalization {
    readonly policy: LanguagePolicy;
    readonly #providers: readonly LocalizationProvider[];

    constructor(options: LocalizationOptions) {
        this.policy = new LanguagePolicy(options);
        this.#providers = [...options.providers ?? ['AcceptLanguage']];
        validateProviders(this.#providers);
    }

    select(request: Pick<Request, 'url' | 'method'> & { headers: Pick<Headers, 'get'> }, webSocket = false): string {
        const url = new URL(request.url);
        const handshake = isLanguageHandshake(request.method, url.pathname, request.headers.get('Accept') ?? '', webSocket);
        const hint = handshake ? this.policy.match(singleQueryValue(url, uiLanguageHint)) : undefined;
        return hint ?? this.selectProvider(url, request.headers);
    }

    private selectProvider(url: URL, headers: Pick<Headers, 'get'>): string {
        let fallback = this.policy.fallback;
        for (const provider of this.#providers) {
            if (provider === 'AcceptLanguage') {
                const accepted = this.policy.accept(headers.get('Accept-Language') ?? '');
                if (accepted.selected) return accepted.selected;
                fallback = accepted.fallback;
                continue;
            }
            const candidate = provider === 'QueryString' ? singleQueryValue(url, 'ui-culture') : cultureCookie(headers.get('Cookie') ?? '');
            const match = this.policy.match(candidate);
            if (match) return match;
        }
        return fallback;
    }

    applyHeaders(headers: Headers, language: string): void {
        headers.set('Content-Language', language);
        if (this.#providers.includes('AcceptLanguage')) headers.set('Vary', mergeVary(headers.get('Vary'), 'Accept-Language'));
        if (this.#providers.includes('Cookie')) {
            headers.set('Vary', mergeVary(headers.get('Vary'), 'Cookie'));
            headers.set('Cache-Control', 'no-store, private');
        }
    }
}

function validateProviders(providers: readonly LocalizationProvider[]): void {
    if (providers.length === 0 || new Set(providers).size !== providers.length)
        throw new Error('UI language providers must be nonempty and distinct');
    if (providers.some(provider => !['AcceptLanguage', 'QueryString', 'Cookie'].includes(provider)))
        throw new Error('Unsupported UI language provider');
}

/** Preserve existing Vary tokens, casing, order and wildcard when combining response headers. */
export function mergeVary(existing: string | null, localized: string): string {
    let result = existing ?? '';
    if (localized.split(',').some(value => value.trim() === '*')) return '*';
    for (const field of localized.split(',')) {
        const token = field.trim();
        if (result.split(',').some(value => ['*', token.toLowerCase()].includes(value.trim().toLowerCase()))) continue;
        result = result ? `${result}, ${token}` : token;
    }
    return result;
}
