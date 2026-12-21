// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.

const identifier = String.raw`[$_\p{ID_Start}][$\u200C\u200D\p{ID_Continue}]*`;
const list = String.raw`\( ?(${identifier}(?: , ${identifier})*(?: ,)?|) ?\)`;
const functionHeader = new RegExp(`^(?:async )?function(?: ${identifier})? ${list} \\{$`, 'u');
const methodHeader = new RegExp(`^(?:static )?(?:async )?#?${identifier} ${list} \\{$`, 'u');
const arrowHeader = new RegExp(`^(?:async )?${list} =>$`, 'u');
const bareArrowHeader = new RegExp(`^(?:async )?(${identifier}) =>$`, 'u');

const trivia = /(?:\s|\/\/[^\r\n\u2028\u2029]*|\/\*[^]*?\*\/)*/y;
const token = new RegExp(`#?${identifier}|[(),{]|=>`, 'uy');
const nativeBody = /^\s*\[\s*native\s+code\s*\]/u;

/** Tokenize just the signature, keeping tokens separated across whitespace and comments. */
function readHeader(source: string): string | undefined {
    const tokens: string[] = [];
    let offset = 0;
    while (offset < source.length) {
        trivia.lastIndex = offset;
        trivia.exec(source);
        token.lastIndex = trivia.lastIndex;
        const match = token.exec(source);
        if (!match) return undefined;
        const value = match[0];
        tokens.push(value);
        offset = token.lastIndex;
        if (value === '=>') return tokens.join(' ');
        if (value === '{') return nativeBody.test(source.slice(offset)) ? undefined : tokens.join(' ');
    }
    return undefined;
}

/** Accept only explicit function, method and arrow signatures with plain positional identifiers. */
export function readParameterNames(method: (...parameters: never[]) => unknown, allowArrows = true): readonly string[] | undefined {
    let source: string;
    try { source = Function.prototype.toString.call(method); } catch { return undefined; }
    const header = readHeader(source);
    if (header === undefined) return undefined;
    const match = functionHeader.exec(header) ?? methodHeader.exec(header) ??
        (allowArrows ? arrowHeader.exec(header) ?? bareArrowHeader.exec(header) : undefined);
    return match?.[1]?.split(/[ ,]+/).filter(Boolean);
}
