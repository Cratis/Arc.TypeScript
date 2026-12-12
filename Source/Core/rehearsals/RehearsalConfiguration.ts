// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.

/** Application settings as a plain object, such as a parsed `appsettings.json`. */
export type Settings = Readonly<Record<string, unknown>>;

/** A section a rehearsal does not set itself: it uses the production value. */
export interface RehearsalConfigurationGap {
    readonly rehearsal: string;
    readonly section: string;
}

const rehearsalsKey = 'rehearsals';

function isSection(value: unknown): value is Settings {
    return value !== null && typeof value === 'object' && !Array.isArray(value);
}

// Configuration keys are found without regard to case, as Arc on .NET reads them.
function keyOf(section: Settings, key: string): string | undefined {
    const lowered = key.toLowerCase();
    return Object.keys(section).find(candidate => candidate.toLowerCase() === lowered);
}

function child(section: unknown, key: string): unknown {
    if (!isSection(section)) return undefined;
    const found = keyOf(section, key);
    return found === undefined ? undefined : section[found];
}

function valueAt(section: unknown, path: string): unknown {
    return path.split(':').filter(key => key.length > 0).reduce<unknown>((current, key) => child(current, key), section);
}

function overlay(production: Settings, rehearsal: Settings): Settings {
    const result: Record<string, unknown> = { ...production };
    for (const [key, value] of Object.entries(rehearsal)) {
        const existing = keyOf(result, key) ?? key;
        result[existing] = isSection(value) && isSection(result[existing]) ? overlay(result[existing], value) : value;
    }
    return result;
}

/**
 * Reads settings for a rehearsal. A value at `rehearsals:<Name>:<key>` replaces the production value at `<key>`; every key a
 * rehearsal does not set falls back to production, one key at a time. Keys and rehearsal names are matched without regard
 * to case. Arrays are replaced as a whole.
 */
export class RehearsalConfiguration {
    constructor(readonly settings: Settings) {}

    /** The settings as the rehearsal sees them; production's when the rehearsal is undefined or sets nothing. */
    for(rehearsal?: string): Settings {
        const own = rehearsal === undefined ? undefined : child(child(this.settings, rehearsalsKey), rehearsal);
        return isSection(own) ? overlay(this.settings, own) : this.settings;
    }

    /** One section or value, by its colon-separated path, as the rehearsal sees it. */
    section(path: string, rehearsal?: string): unknown {
        return valueAt(this.for(rehearsal), path);
    }

    /** The sections each rehearsal leaves to production, for a startup report of integrations without a rehearsal-specific value. */
    gaps(sections: readonly string[], rehearsals: readonly string[]): readonly RehearsalConfigurationGap[] {
        const declared = child(this.settings, rehearsalsKey);
        return rehearsals.flatMap(rehearsal => sections
            .filter(section => valueAt(child(declared, rehearsal), section) === undefined)
            .map(section => ({ rehearsal, section })));
    }
}
