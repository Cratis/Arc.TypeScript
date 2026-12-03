// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.

const language = '([a-z]{2,3}(?:-[a-z]{3}){0,3}|[a-z]{4,8})';
const script = '(-[a-z]{4})?';
const region = '(-(?:[a-z]{2}|[0-9]{3}))?';
const variants = '((?:-(?:[a-z0-9]{5,8}|[0-9][a-z0-9]{3}))*)';
const extensions = '((?:-[a-wy-z0-9](?:-[a-z0-9]{2,8})+)*)';
const privateUse = '(?:-x(?:-[a-z0-9]{1,8})+)?';
const concrete = new RegExp(`^${language}${script}${region}${variants}${extensions}${privateUse}$`);

function unique(parts: readonly string[]): boolean { return new Set(parts).size === parts.length; }

function parse(tag: string): RegExpExecArray | null {
    if (tag.length > 35 || tag.split('-').length > 8 || !/^[a-zA-Z0-9-]+$/.test(tag)) return null;
    const match = concrete.exec(tag.toLowerCase());
    if (!match || !unique(match[4]!.split('-')) || !unique(match[5]!.split('-').filter(part => part.length === 1))) return null;
    return match;
}

/** Validate the full candidate, then strip extensions and private use without implicit aliases. */
export function baseTag(tag: string): string | undefined { return parse(tag)?.slice(1, 5).join(''); }

/** Validate and case the configured spelling; native canonicalization must not introduce aliases. */
export function canonicalBase(tag: string): string | undefined {
    const parts = parse(tag);
    if (!parts || parts.slice(1, 5).join('').length !== tag.length) return undefined;
    const [, primary, scriptPart = '', regionPart = '', variantPart = ''] = parts;
    return primary! + (scriptPart ? `-${scriptPart[1]!.toUpperCase()}${scriptPart.slice(2)}` : '') +
        regionPart.toUpperCase() + variantPart;
}
