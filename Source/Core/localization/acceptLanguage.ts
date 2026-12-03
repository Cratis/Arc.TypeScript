// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import { baseTag } from './languageTag.js';
import type { LanguageAliases } from './LanguageAliases.js';

interface Preference { tag: string; alias: string; weight: number; index: number }

/** Parse an RFC 9110 quality parameter; invalid parameters have weight -1. */
export function quality(parameter: string): number {
    return /^q=(?:0(?:\.[0-9]{0,3})?|1(?:\.0{0,3})?)$/i.test(parameter) ? Number(parameter.slice(2)) : -1;
}

export function preferences(header: string, aliases: LanguageAliases): readonly Preference[] {
    if (new TextEncoder().encode(header).length > 8192) return [];
    const entries = new Map<string, Preference>();
    header.split(',', 32).forEach((item, index) => {
        const firstParameter = item.indexOf(';');
        const range = trimOws(firstParameter < 0 ? item : item.slice(0, firstParameter));
        const tag = range === '*' ? range : baseTag(range);
        if (!tag) return;
        const weight = firstParameter < 0 ? 1 : quality(trimOws(item.slice(firstParameter + 1)));
        if (weight >= 0 && weight > (entries.get(tag)?.weight ?? -1))
            entries.set(tag, { tag, alias: aliases.resolve(tag), weight, index });
    });
    return [...entries.values()].sort((a, b) => b.weight - a.weight || a.index - b.index);
}

export function trimOws(text: string): string { return text.replace(/^[ \t]+|[ \t]+$/g, ''); }

function prefixLength(prefix: string, tag: string): number {
    if (prefix === '*') return 0;
    return prefix === tag || tag.startsWith(`${prefix}-`) ? prefix.length : -1;
}

export function eligible(ranges: readonly Preference[], tag: string): boolean {
    let positive = -1;
    let excluded = -1;
    for (const range of ranges) {
        // Prefer a written prefix over an equally specific alias, then prefer exclusion on ties.
        const rank = Math.max(2 * prefixLength(range.tag, tag) + 1, 2 * prefixLength(range.alias, tag));
        if (range.weight === 0) excluded = Math.max(rank, excluded);
        else positive = Math.max(rank, positive);
    }
    return excluded < 0 || positive > excluded;
}
