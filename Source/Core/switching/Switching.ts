// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import type { Principal } from '../identity/Principal.js';
import { RehearsalHeaders } from '../rehearsals/RehearsalHeaders.js';
import { isValidRehearsalName } from '../rehearsals/RehearsalName.js';
import { RehearsalRefusal } from '../rehearsals/RehearsalRefusal.js';
import type { RehearsalResolution } from '../rehearsals/RehearsalResolution.js';
import type { Rehearsals } from '../rehearsals/Rehearsals.js';
import { RehearsalTrust } from '../rehearsals/RehearsalTrust.js';
import { parseAvailabilityOverridePermission, type AvailabilityOverridePermission } from './AvailabilityOverridePermission.js';
import type { ForwardedRehearsalProof } from '../authentication/forwardedIdentity/ForwardedRehearsalProof.js';
import { roleSwitchingPolicy } from './roleSwitchingPolicy.js';
import type { SwitchingOptions } from './SwitchingOptions.js';
import type { SwitchingPolicy } from './SwitchingPolicy.js';
import type { SelectableRehearsals, SwitchingState, SwitchingStatus } from './SwitchingStatus.js';

function header(headers: Headers, name: string): string | undefined {
    const value = headers.get(name)?.trim();
    return value ? value : undefined;
}

/**
 * Applies the rehearsal trust rules:
 * - Under a verified version 3 forwarded identity proof, the rehearsal, the overrides and the permission it covers are used:
 *   AuthProxy confirmed them with the application.
 * - On a Development host, the rehearsal and overrides headers are accepted directly, with the override permission `widen`.
 * - Behind a verifier of forwarded identity (`forwardedIdentity`), a rehearsal no proof covers is refused as not proven.
 * - On any other host, the application lock (`allowRehearsalSwitching`) and the switching policy decide for the caller.
 *
 * A rehearsal that is asked for and not allowed is refused, never silently ignored. Overrides the caller may not apply are
 * dropped. The `x-cratis-branch` header is never read, and `x-cratis-availability-override-permission` only through a proof.
 */
export class Switching {
    readonly policy: SwitchingPolicy;

    constructor(readonly rehearsals: Rehearsals, readonly options: SwitchingOptions = {}, readonly development = false,
        readonly forwardedIdentity = false) {
        this.policy = options.policy ?? roleSwitchingPolicy(options);
    }

    /** Whether AuthProxy may confirm selections: rehearsal switching or an override permission is configured. */
    static isOffered(options: SwitchingOptions | undefined): boolean {
        return options?.allowRehearsalSwitching === true || (options?.overridePermission ?? 'none') !== 'none';
    }

    /** Decide the rehearsal and overrides a request may use. */
    async resolve(headers: Headers, principal: Principal | undefined, proof?: ForwardedRehearsalProof): Promise<RehearsalResolution> {
        const requested = header(headers, RehearsalHeaders.rehearsal);
        const overrides = header(headers, RehearsalHeaders.availabilityOverrides);
        if (requested !== undefined && !isValidRehearsalName(requested)) return { accepted: false, refusal: RehearsalRefusal.Malformed };
        if (proof) return this.#proven(proof);
        const rehearsal = requested === undefined ? undefined : this.rehearsals.get(requested);
        if (requested !== undefined && !rehearsal) return { accepted: false, refusal: RehearsalRefusal.Undeclared };
        if (this.development) return { accepted: true, rehearsal, overrides, overridePermission: 'widen', trust: RehearsalTrust.Development };
        if (this.forwardedIdentity) return rehearsal ? { accepted: false, refusal: RehearsalRefusal.NotProven }
            : { accepted: true, overridePermission: 'none', trust: RehearsalTrust.Default };
        if (rehearsal) {
            if (this.options.allowRehearsalSwitching !== true) return { accepted: false, refusal: RehearsalRefusal.SwitchingNotAllowed };
            if (!await this.policy.canSelectRehearsal(principal, rehearsal)) return { accepted: false, refusal: RehearsalRefusal.NotPermitted };
        }
        const overridePermission = overrides === undefined ? 'none' : await this.policy.overridePermissionFor(principal);
        const permitted = overridePermission === 'none' ? undefined : overrides;
        return { accepted: true, rehearsal, overrides: permitted, overridePermission,
            trust: rehearsal || permitted ? RehearsalTrust.Policy : RehearsalTrust.Default };
    }

    /** The rehearsals the caller may select and how far it may override availability, as AuthProxy confirms them. */
    async selectable(principal: Principal | undefined): Promise<SelectableRehearsals> {
        const rehearsals: string[] = [];
        if (this.options.allowRehearsalSwitching === true && principal?.isAuthenticated === true)
            for (const rehearsal of this.rehearsals.all)
                if (await this.policy.canSelectRehearsal(principal, rehearsal)) rehearsals.push(rehearsal.name);
        return { rehearsals, overridePermission: await this.#permissionFor(principal) };
    }

    /** What the caller can switch, for `/.cratis/me`. */
    async describe(principal: Principal | undefined): Promise<SwitchingStatus> {
        const declared = this.rehearsals.all.length > 0;
        const tenant: SwitchingState = this.development || this.options.allowTenantSwitching === true ? 'selectable' : 'fixed';
        const user: SwitchingState = this.development ? 'selectable' : 'fixed';
        if (this.development) return { tenant, rehearsal: declared ? 'selectable' : 'fixed', user, overrides: 'widen' };
        const selectable = await this.selectable(principal);
        const rehearsal: SwitchingState = !declared ? 'fixed' : selectable.rehearsals.length > 0 ? 'selectable' : 'not-allowed';
        return { tenant, rehearsal, user, overrides: selectable.overridePermission };
    }

    #proven(proof: ForwardedRehearsalProof): RehearsalResolution {
        const rehearsal = proof.rehearsal === undefined ? undefined : this.rehearsals.get(proof.rehearsal);
        if (proof.rehearsal !== undefined && !rehearsal) return { accepted: false, refusal: RehearsalRefusal.Undeclared };
        const overridePermission = parseAvailabilityOverridePermission(proof.permission) ?? 'none';
        return { accepted: true, rehearsal, overrides: overridePermission === 'none' ? undefined : proof.overrides, overridePermission,
            trust: rehearsal || proof.overrides ? RehearsalTrust.Proof : RehearsalTrust.Default };
    }

    async #permissionFor(principal: Principal | undefined): Promise<AvailabilityOverridePermission> {
        return principal?.isAuthenticated === true ? await this.policy.overridePermissionFor(principal) : 'none';
    }
}
