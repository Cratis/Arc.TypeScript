// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import type { Principal } from '../identity/Principal.js';
import { parseAvailabilityOverridePermission } from './AvailabilityOverridePermission.js';
import type { SwitchingOptions } from './SwitchingOptions.js';

/** The startup warning for the deprecated `overridePermission` and `overrideRoles` settings, which grant nothing. */
export const deprecatedOverrideSettingsWarning = 'Deprecated rehearsal override settings are ignored; declare overrides on the rehearsal instead';

/**
 * The entries of a role setting: a comma-separated string is split, each entry of a list is one role. Undefined when the
 * value is neither a string nor a dense list of strings.
 */
function entriesOf(value: unknown): string[] | undefined {
    if (typeof value === 'string') return value.split(',');
    return Array.isArray(value) ? ownStrings(value as unknown[]) : undefined;
}

/**
 * The own indexed entries of a list when every one is a string. Read by index rather than through the list's iterator,
 * which a list can replace; a hole or an entry of another type gives undefined.
 */
function ownStrings(list: readonly unknown[]): string[] | undefined {
    const length = list.length;
    const entries: string[] = [];
    for (let index = 0; index < length; index++) {
        if (!Object.hasOwn(list, index)) return undefined;
        const entry = list[index];
        if (typeof entry !== 'string') return undefined;
        entries.push(entry);
    }
    return entries;
}

/**
 * The roles of the deprecated `rehearsalRoles` setting: a comma-separated string or a list of roles, trimmed, with blank
 * entries dropped. Undefined, adding no requirement, when it is not set or no entry remains.
 * @throws When the value is neither a string nor a list of strings: a restriction that cannot be read is not dropped.
 */
export function rehearsalRolesOf(value: unknown): readonly string[] | undefined {
    if (value === undefined || value === null) return undefined;
    const entries = entriesOf(value);
    if (!entries) throw new Error('Cratis:Arc:Switching:RehearsalRoles must be a comma-separated string or a list of role names');
    const roles = entries.map(entry => entry.trim()).filter(entry => entry.length > 0);
    return roles.length > 0 ? roles : undefined;
}

/** Whether the principal holds one of the roles. A principal whose roles cannot all be read as strings holds none. */
export function holdsAnyRole(principal: Principal | undefined, roles: readonly string[]): boolean {
    try {
        const held: unknown = principal?.roles;
        const read = Array.isArray(held) ? ownStrings(held as unknown[]) : undefined;
        return read !== undefined && read.some(role => roles.includes(role));
    } catch {
        return false;
    }
}

/**
 * What to report at startup about the deprecated override settings: one warning when `overridePermission` is not `none`
 * or `overrideRoles` is not empty, and each value that cannot be read. Neither setting changes a decision. A value that
 * cannot be read is not repeated in the report.
 */
export function deprecatedSwitchingSettingsReports(options: SwitchingOptions | undefined): string[] {
    const reports: string[] = [];
    const permission: unknown = options?.overridePermission;
    let deprecated = false;
    if (permission !== undefined && permission !== null) {
        const parsed = parseAvailabilityOverridePermission(permission);
        if (parsed === undefined) {
            reports.push('The deprecated rehearsal override permission cannot be read and is ignored');
            deprecated = true;
        } else deprecated = parsed !== 'none';
    }
    const roles: unknown = options?.overrideRoles;
    if (roles !== undefined && roles !== null) {
        const entries = entriesOf(roles);
        if (!entries) {
            reports.push('The deprecated rehearsal override roles cannot be read and are ignored');
            deprecated = true;
        } else if (entries.some(entry => entry.trim().length > 0)) deprecated = true;
    }
    if (deprecated) reports.unshift(deprecatedOverrideSettingsWarning);
    return reports;
}
