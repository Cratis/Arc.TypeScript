// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.

/** Supported sources of the request UI language. */
export type LocalizationProvider = 'AcceptLanguage' | 'QueryString' | 'Cookie';

/** Host UI-language policy. Does not affect formatting, JSON or stored data. */
export interface LocalizationOptions {
    /** Ordered, nonempty list of distinct BCP 47 base tags. */
    languages: readonly string[];
    /** A supported language. */
    default: string;
    /** Providers tried in order; omitted means AcceptLanguage only. */
    providers?: readonly LocalizationProvider[];
    /** Explicit whole-tag or primary-language aliases. */
    aliases?: Readonly<Record<string, string>>;
}
