// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.

/** Named message arguments; numbers must be finite and integer values must be safe in JavaScript. */
export type MessageArguments = Readonly<Record<string, string | boolean | number>>;

export function scalarMessageArguments(args: MessageArguments): MessageArguments {
    if (!args || typeof args !== 'object' || Array.isArray(args)) return {};
    return Object.fromEntries(Object.entries(args).filter(([, value]) => isScalar(value)));
}

function isScalar(value: unknown): boolean {
    if (typeof value === 'string' || typeof value === 'boolean') return true;
    if (typeof value !== 'number' || !Number.isFinite(value)) return false;
    return !Number.isInteger(value) || Number.isSafeInteger(value);
}
