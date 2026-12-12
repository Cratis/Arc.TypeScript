// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import type { Principal } from '../identity/Principal.js';
import type { SwitchingOptions } from './SwitchingOptions.js';
import type { SwitchingPolicy } from './SwitchingPolicy.js';

function roles(value: string | undefined): readonly string[] {
    return (value ?? '').split(',').map(role => role.trim()).filter(role => role.length > 0);
}

function isInAnyRole(principal: Principal | undefined, required: readonly string[]): boolean {
    if (principal?.isAuthenticated !== true) return false;
    return required.length === 0 || required.some(role => principal.roles.includes(role));
}

/**
 * The default {@link SwitchingPolicy}: an authenticated caller in any of the configured roles (any authenticated caller
 * when no roles are configured) may select every rehearsal and gets the configured override permission.
 */
export function roleSwitchingPolicy(switching: SwitchingOptions = {}): SwitchingPolicy {
    const rehearsalRoles = roles(switching.rehearsalRoles);
    const overrideRoles = roles(switching.overrideRoles);
    return {
        canSelectRehearsal: principal => switching.allowRehearsalSwitching === true && isInAnyRole(principal, rehearsalRoles),
        overridePermissionFor: principal => isInAnyRole(principal, overrideRoles) ? switching.overridePermission ?? 'none' : 'none'
    };
}
