// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import type { Part } from './engine.js';

/** The names a node of the availability tree uses itself on the client. */
const reserved = ['isAvailable', 'reason'];

/** A name that cannot be part of the availability tree. */
export class AvailabilityTreeError extends Error {
    constructor(message: string) {
        super(message);
        this.name = 'AvailabilityTreeError';
    }
}

type Level = { [name: string]: Level | string };

const identifier = /^[A-Za-z_$][A-Za-z0-9_$]*$/;
const quote = (value: string): string => `'${value.replaceAll('\\', '\\\\').replaceAll("'", "\\'")}'`;
const key = (name: string): string => identifier.test(name) ? name : quote(name);

function add(root: Level, segments: readonly string[], name: string): void {
    let level = root;
    segments.forEach((segment, index) => {
        const where = segments.slice(0, index + 1).join('.');
        if (reserved.includes(segment))
            throw new AvailabilityTreeError(`'${where}' (for ${name}) cannot be part of the availability tree: '${segment}' is a member of every node. Rename it.`);
        if (index === segments.length - 1) {
            if (segment in level)
                throw new AvailabilityTreeError(`'${where}' is both a part (${name}) and the name of a module, feature or slice. Rename one.`);
            level[segment] = name;
            return;
        }
        const child = level[segment] ?? (level[segment] = {});
        if (typeof child === 'string')
            throw new AvailabilityTreeError(`'${where}' is both a part (${child}) and the name of a module, feature or slice. Rename one.`);
        level = child as Level;
    });
}

function write(level: Level, depth: number): string {
    const names = Object.keys(level).sort();
    if (names.length === 0) return '{}';
    const indent = ' '.repeat((depth + 1) * 4);
    const lines = names.map(name => {
        const value = level[name];
        return `${indent}${key(name)}: ${typeof value === 'string' ? quote(value) : write(value!, depth + 1)}`;
    });
    return `{\n${lines.join(',\n')}\n${' '.repeat(depth * 4)}}`;
}

/**
 * The TypeScript module of the availability tree: the structure of the application as clients navigate it for what is
 * available. Modules, features, sub-features and slices are nested objects; each command and query is the full name the
 * server reports it by when it is not available. A client derives what is available at every level from the parts the
 * server lists, so it needs this structure to know which parts sit below which level.
 */
export function renderAvailabilityTree(parts: readonly Part[]): string {
    const root: Level = {};
    for (const part of parts) {
        const leaf = part.name.split('.').at(-1)!;
        const segments = [part.module, ...part.feature.split('.'), part.slice].filter(_ => _.length > 0);
        add(root, [...segments, leaf], part.name);
    }
    return '/**\n * The structure of the application for availability: modules, features, sub-features and slices, with the\n' +
        ' * commands and queries as the full names the server knows them by.\n * Pass it to `useAvailability` to navigate what is available.\n */\n' +
        `export const availability = ${write(root, 0)} as const;\n`;
}
