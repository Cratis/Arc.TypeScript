// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.

const simpleName = /^[A-Za-z_$][A-Za-z0-9_$]*$/;

/** Remove comments, leaving string and template contents out of the way; returns undefined when the source is not plainly readable. */
function stripComments(source: string): string | undefined {
    let output = '';
    for (let index = 0; index < source.length; index++) {
        const char = source[index]!;
        if (char === '/' && source[index + 1] === '/') { while (index < source.length && source[index] !== '\n') index++; continue; }
        if (char === '/' && source[index + 1] === '*') {
            const end = source.indexOf('*/', index + 2);
            if (end < 0) return undefined;
            index = end + 1; output += ' '; continue;
        }
        output += char;
    }
    return output;
}

/**
 * The declared parameter names of a function, read from its source text. Returns undefined whenever they cannot be read with
 * certainty: native or bound functions, destructured or rest parameters, or anything the parser does not recognise.
 * A default value is tolerated and ignored. Names are those in the running code, so a minifier that renames parameters defeats
 * a name comparison; position stays authoritative for what is injected.
 */
export function readParameterNames(method: (...parameters: never[]) => unknown): readonly string[] | undefined {
    let source: string;
    try { source = Function.prototype.toString.call(method); } catch { return undefined; }
    const text = stripComments(source);
    if (text === undefined) return undefined;
    const open = text.indexOf('(');
    if (open < 0) return undefined;
    // `async x => ...` and `x => ...` carry a single bare parameter before any parenthesis.
    const head = text.slice(0, open);
    if (head.includes('=>') || head.includes('{')) return undefined;
    const names: string[] = [];
    let depth = 0; let current = ''; let closed = false;
    for (let index = open + 1; index < text.length; index++) {
        const char = text[index]!;
        if (char === '"' || char === '\'' || char === '`') {
            // A string only appears inside a default value; skip it whole.
            current += char;
            for (index++; index < text.length && text[index] !== char; index++) { if (text[index] === '\\') index++; current += text[index] ?? ''; }
            current += char;
            continue;
        }
        if ('([{'.includes(char)) depth++;
        if (')]}'.includes(char)) {
            if (depth === 0) { if (char !== ')') return undefined; closed = true; }
            else depth--;
        }
        if (closed || depth === 0 && char === ',') {
            const declaration = current.trim();
            current = '';
            if (declaration.length) {
                const name = declaration.split('=')[0]!.trim();
                if (!simpleName.test(name)) return undefined;
                names.push(name);
            }
            if (closed) return names;
            continue;
        }
        current += char;
    }
    return undefined;
}
