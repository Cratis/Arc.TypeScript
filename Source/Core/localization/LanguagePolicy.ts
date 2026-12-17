// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import { eligible, preferences } from './acceptLanguage.js';
import { LanguageAliases } from './LanguageAliases.js';
import { baseTag, canonicalBase } from './languageTag.js';
import type { LocalizationOptions } from './LocalizationOptions.js';

export class LanguagePolicy {
    readonly #spelling = new Map<string, string>();
    readonly #aliases: LanguageAliases;
    readonly fallback: string;

    constructor(options: LocalizationOptions) {
        for (const tag of options.languages) {
            const canonical = canonicalBase(tag);
            const key = canonical?.toLowerCase();
            if (!canonical || !key || this.#spelling.has(key)) throw new Error(`Invalid or duplicate UI language: ${tag}`);
            this.#spelling.set(key, canonical);
        }
        const fallback = this.#spelling.get(canonicalBase(options.default)?.toLowerCase() ?? '');
        if (!fallback) throw new Error('Default UI language must be supported');
        this.fallback = fallback;
        this.#aliases = new LanguageAliases(options.aliases);
    }

    match(tag: string, available: (tag: string) => boolean = () => true): string | undefined {
        const base = baseTag(tag);
        return base ? this.matchBase(base, available) : undefined;
    }

    /**
     * The supported language a tag selects, or its nearest supported parent, without trying a regional descendant.
     * A supported tag walks its own parents; aliases resolve only a tag that is not supported itself.
     */
    matchSelfOrParent(tag: string, available: (tag: string) => boolean): string | undefined {
        const base = baseTag(tag);
        if (!base) return undefined;
        for (let candidate = this.#spelling.has(base) ? base : this.#aliases.resolve(base); candidate; candidate = parent(candidate)) {
            if (this.#spelling.has(candidate) && available(candidate)) return this.#spelling.get(candidate);
        }
        return undefined;
    }

    accept(header: string): { selected?: string; fallback: string } {
        const ranges = preferences(header, this.#aliases);
        const available = (tag: string): boolean => eligible(ranges, tag);
        const first = available(this.fallback.toLowerCase()) ? this.fallback : this.#spelling.get([...this.#spelling.keys()].find(available) ?? '');
        const fallback = first ?? this.fallback;
        for (const entry of ranges) {
            if (entry.weight === 0) break;
            if (entry.tag === '*') return { selected: first, fallback };
            const selected = this.matchBase(entry.tag, available);
            if (selected) return { selected, fallback };
        }
        return { fallback };
    }

    private matchBase(base: string, available: (tag: string) => boolean): string | undefined {
        if (this.#spelling.has(base) && available(base)) return this.#spelling.get(base);
        const resolved = this.#aliases.resolve(base);
        for (let candidate = resolved; candidate; candidate = parent(candidate)) {
            if (this.#spelling.has(candidate) && available(candidate)) return this.#spelling.get(candidate);
        }
        let unique: string | undefined;
        for (const [candidate, tag] of this.#spelling) {
            if (!candidate.startsWith(`${resolved}-`) || !available(candidate)) continue;
            if (unique) return undefined;
            unique = tag;
        }
        return unique;
    }
}

function parent(tag: string): string {
    const index = tag.lastIndexOf('-');
    if (index === -1) return '';
    const shorter = tag.slice(0, index);
    return shorter.at(-2) === '-' ? shorter.slice(0, -2) : shorter;
}
