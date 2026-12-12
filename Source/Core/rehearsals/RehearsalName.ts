// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.

const pattern = /^[A-Za-z][A-Za-z0-9-]{0,31}$/;

/** The names that can never be a rehearsal. The absence of a rehearsal is production. */
export const reservedRehearsalNames: readonly string[] = Object.freeze(['Production', 'Main']);

/**
 * Whether a value can name a rehearsal: a letter, followed by up to 31 letters, digits or dashes, and not one of the
 * {@link reservedRehearsalNames}, without regard to case.
 */
export function isValidRehearsalName(value: unknown): value is string {
    return typeof value === 'string' && pattern.test(value) &&
        !reservedRehearsalNames.some(reserved => reserved.toLowerCase() === value.toLowerCase());
}

/** The lowercase form of a rehearsal name, used in physical names such as the `~staging` suffix of a collection. */
export function physicalRehearsalName(name: string): string {
    return name.toLowerCase();
}
