// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import { canonicalBase } from './languageTag.js';

function primary(tag: string): string { return tag.split('-', 1)[0]!; }

function cyclic(start: string, next: (tag: string) => string | undefined): boolean {
    const seen = new Set<string>();
    for (let tag: string | undefined = start; tag; tag = next(tag)) {
        if (seen.has(tag)) return true;
        seen.add(tag);
    }
    return false;
}

export class LanguageAliases {
    readonly #entries = new Map<string, string>();

    constructor(entries: Readonly<Record<string, string>> = {}) {
        for (const [key, value] of Object.entries(entries)) {
            const source = canonicalBase(key)?.toLowerCase();
            const target = canonicalBase(value)?.toLowerCase();
            if (!source || !target || this.#entries.has(source)) throw new Error('Invalid or duplicate UI language alias');
            this.#entries.set(source, target);
        }
        for (const tag of this.#entries.keys()) {
            const languageTarget = (value: string): string => primary(this.#entries.get(value) ?? '');
            if (cyclic(tag, languageTarget) || cyclic(tag, value => this.rewrite(value)))
                throw new Error('UI language aliases must be cycle-free');
        }
    }

    resolve(tag: string): string {
        for (let next = this.rewrite(tag); next; next = this.rewrite(tag)) tag = next;
        return tag;
    }

    private rewrite(tag: string): string | undefined {
        const language = primary(tag);
        const replacement = this.#entries.get(language);
        return this.#entries.get(tag) ?? (replacement && replacement + tag.slice(language.length));
    }
}
