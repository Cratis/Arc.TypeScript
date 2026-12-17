// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import type { LanguagePolicy } from './LanguagePolicy.js';
import { canonicalBase } from './languageTag.js';

/** Application message IDs and their text or templates, grouped by base language. */
export type MessageCatalog = Readonly<Record<string, Readonly<Record<string, string>>>>;

export class MessageCatalogs {
    readonly #byLanguage = new Map<string, Map<string, string>>();

    add(catalog: MessageCatalog): void {
        const additions = new Map<string, Map<string, string>>();
        for (const [tag, messages] of Object.entries(catalog)) {
            const language = canonicalBase(tag)?.toLowerCase();
            if (!language) throw new Error(`Invalid catalog language: ${tag}`);
            const entries = additions.get(language) ?? new Map<string, string>();
            for (const [id, text] of Object.entries(messages)) {
                if (!id || entries.has(id) || this.#byLanguage.get(language)?.has(id))
                    throw new Error(`Empty or duplicate catalog message ID: ${id} (${tag})`);
                entries.set(id, text);
            }
            additions.set(language, entries);
        }
        for (const [language, entries] of additions) {
            const merged = new Map(this.#byLanguage.get(language));
            for (const [id, text] of entries) merged.set(id, text);
            this.#byLanguage.set(language, merged);
        }
    }

    message(id: string, tag: string, policy?: LanguagePolicy): string | undefined {
        const available = (language: string): boolean => this.#byLanguage.get(language)?.has(id) === true;
        const lookup = (language: string): string | undefined => this.#byLanguage.get(language.toLowerCase())?.get(id);
        // The selected language or its supported parent, then the default and English: never a regional descendant.
        const selected = policy ? policy.matchSelfOrParent(tag, available) ?? policy.fallback : tag;
        return lookup(selected) ?? lookup('en');
    }
}
