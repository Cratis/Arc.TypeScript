// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import type { ForwardedRehearsalProof } from '../authentication/forwardedIdentity/ForwardedRehearsalProof.js';
import type { RehearsalContext } from '../rehearsals/RehearsalContext.js';
import { RehearsalAccess } from '../rehearsals/RehearsalAccess.js';
import type { RehearsalDefinition } from '../rehearsals/RehearsalDefinition.js';
import { RehearsalHeaders } from '../rehearsals/RehearsalHeaders.js';
import { isValidRehearsalName } from '../rehearsals/RehearsalName.js';
import { accessOf, refusalOf, RehearsalRefusal, rehearsalRefusalWireForm } from '../rehearsals/RehearsalRefusal.js';
import type { RehearsalResolution } from '../rehearsals/RehearsalResolution.js';
import type { Rehearsals } from '../rehearsals/Rehearsals.js';
import { RehearsalTrust } from '../rehearsals/RehearsalTrust.js';
import { parseAvailabilityOverridePermission, type AvailabilityOverridePermission } from './AvailabilityOverridePermission.js';
import { holdsAnyRole, rehearsalRolesOf } from './deprecatedSwitchingSettings.js';
import { rehearsalGatesPolicy, type RehearsalGateEvaluator } from './rehearsalGatesPolicy.js';
import type { SwitchingCaller } from './SwitchingCaller.js';
import type { SwitchingOptions } from './SwitchingOptions.js';
import type { SwitchingPolicy } from './SwitchingPolicy.js';
import type { SelectableRehearsals, SwitchingState, SwitchingStatus } from './SwitchingStatus.js';

function header(headers: Headers, name: string): string | undefined {
    const value = headers.get(name)?.trim();
    return value ? value : undefined;
}

const decidesNothing: RehearsalGateEvaluator = { isAvailableTo: () => Promise.resolve(false), isAuthorizedBy: () => Promise.resolve(false) };

/**
 * Applies the rehearsal trust rules:
 * - Under a verified version 3 forwarded identity proof, the rehearsal, the overrides and the permission it covers are used:
 *   AuthProxy confirmed them with the application.
 * - An on-behalf session, a principal with an `actor`, is pinned: it runs in the rehearsal a proof carries, otherwise in
 *   production, and a rehearsal or overrides it asks for without a proof are refused as not proven.
 * - On a Development host, the rehearsal and overrides headers are accepted directly, with the override permission `widen`.
 * - Behind a verifier of forwarded identity (`forwardedIdentity`), a rehearsal no proof covers is refused as not proven.
 * - On any other host, the application lock (`allowRehearsalSwitching`) and then the rehearsal's gates decide: availability
 *   first, then authorization. The deprecated `rehearsalRoles`, when set, then also require one of their roles. Overrides
 *   are possible only inside a rehearsal that declares them; production runs as declared.
 *
 * A rehearsal that is asked for and not allowed is refused, never silently ignored. Overrides the caller may not apply are
 * dropped. The `x-cratis-branch` header is never read, and `x-cratis-availability-override-permission` only through a proof.
 */
export class Switching {
    readonly policy: SwitchingPolicy;
    readonly #rehearsalRoles: readonly string[] | undefined;

    constructor(readonly rehearsals: Rehearsals, readonly options: SwitchingOptions = {}, readonly development = false,
        readonly forwardedIdentity = false, gates: RehearsalGateEvaluator = decidesNothing) {
        this.policy = options.policy ?? rehearsalGatesPolicy(gates);
        this.#rehearsalRoles = rehearsalRolesOf(options.rehearsalRoles);
    }

    /** Whether AuthProxy may confirm selections: the application allows rehearsal switching. */
    static isOffered(options: SwitchingOptions | undefined): boolean {
        return options?.allowRehearsalSwitching === true;
    }

    /** Decide the rehearsal and overrides a request may use. */
    async resolve(headers: Headers, caller: SwitchingCaller, proof?: ForwardedRehearsalProof): Promise<RehearsalResolution> {
        const requested = header(headers, RehearsalHeaders.rehearsal);
        const overrides = header(headers, RehearsalHeaders.availabilityOverrides);
        if (requested !== undefined && !isValidRehearsalName(requested)) return { accepted: false, refusal: RehearsalRefusal.Malformed };
        if (proof) return this.#proven(proof);
        // An on-behalf session is pinned to the rehearsal AuthProxy started it in, which only a proof carries: the actor
        // never selects one, and without a proof the session runs in production.
        if (caller.principal?.actor !== undefined)
            return requested !== undefined || overrides !== undefined ? { accepted: false, refusal: RehearsalRefusal.NotProven }
                : { accepted: true, overridePermission: 'none', trust: RehearsalTrust.Default };
        const rehearsal = requested === undefined ? undefined : this.rehearsals.get(requested);
        if (this.development) return requested !== undefined && !rehearsal ? { accepted: false, refusal: RehearsalRefusal.Undeclared }
            : { accepted: true, rehearsal, overrides, overridePermission: 'widen', trust: RehearsalTrust.Development };
        if (this.forwardedIdentity && requested !== undefined) return { accepted: false, refusal: RehearsalRefusal.NotProven };
        if (requested === undefined) return { accepted: true, overridePermission: 'none', trust: RehearsalTrust.Default };
        if (!rehearsal) return { accepted: false, refusal: RehearsalRefusal.Undeclared };
        const refusal = await this.refusalFor(caller, rehearsal);
        if (refusal !== undefined) return { accepted: false, refusal };
        const overridePermission = await this.policy.overridePermissionFor(caller, rehearsal);
        return { accepted: true, rehearsal, overrides: overridePermission === 'none' ? undefined : overrides, overridePermission,
            trust: RehearsalTrust.Policy };
    }

    /**
     * Why the caller may not select a rehearsal, or undefined when it may: the application lock first, then the policy,
     * then the deprecated `rehearsalRoles`, which only narrow what the policy allows.
     */
    async refusalFor(caller: SwitchingCaller, rehearsal: RehearsalDefinition): Promise<RehearsalRefusal | undefined> {
        if (this.development) return undefined;
        if (this.options.allowRehearsalSwitching !== true) return RehearsalRefusal.SwitchingNotAllowed;
        const refusal = refusalOf(await this.policy.accessTo(caller, rehearsal));
        if (refusal !== undefined) return refusal;
        return this.#rehearsalRoles === undefined || holdsAnyRole(caller.principal, this.#rehearsalRoles) ? undefined : RehearsalRefusal.NotPermitted;
    }

    /** Whether the caller may select a rehearsal, and who to ask when not: `not-available` (the operator) or `forbidden` (the application owner). */
    async accessTo(caller: SwitchingCaller, rehearsal: RehearsalDefinition): Promise<RehearsalAccess> {
        return accessOf(await this.refusalFor(caller, rehearsal));
    }

    /**
     * The rehearsals the caller may select, as AuthProxy confirms them. When a rehearsal is asked for, the answer carries the
     * override permission inside it, or why it is refused.
     */
    async selectable(caller: SwitchingCaller, requested?: string): Promise<SelectableRehearsals> {
        const rehearsals: string[] = [];
        const refusals = new Map<string, RehearsalRefusal>();
        if (caller.principal?.isAuthenticated === true)
            for (const rehearsal of this.rehearsals.all) {
                const refusal = await this.refusalFor(caller, rehearsal);
                if (refusal === undefined) rehearsals.push(rehearsal.name);
                else refusals.set(rehearsal.name, refusal);
            }
        const asked = requested?.trim();
        if (!asked) return { rehearsals, overridePermission: 'none' };
        const definition = isValidRehearsalName(asked) ? this.rehearsals.get(asked) : undefined;
        if (!definition) return { rehearsals, overridePermission: 'none', refusal: 'undeclared' };
        const refusal = caller.principal?.isAuthenticated === true ? refusals.get(definition.name) : RehearsalRefusal.NotPermitted;
        if (refusal !== undefined) return { rehearsals, overridePermission: 'none', refusal: rehearsalRefusalWireForm(refusal) as SelectableRehearsals['refusal'] };
        return { rehearsals, overridePermission: await this.#overridePermissionFor(caller, definition) };
    }

    /** What the caller can switch, for `/.cratis/me`. Outside Development, overrides are possible only inside a rehearsal. */
    async describe(caller: SwitchingCaller, current?: RehearsalContext): Promise<SwitchingStatus> {
        const declared = this.rehearsals.all.length > 0;
        const tenant: SwitchingState = this.development || this.options.allowTenantSwitching === true ? 'selectable' : 'fixed';
        const user: SwitchingState = this.development ? 'selectable' : 'fixed';
        if (this.development) return { tenant, rehearsal: declared ? 'selectable' : 'fixed', user, overrides: 'widen' };
        const selectable = await this.selectable(caller);
        const rehearsal: SwitchingState = !declared ? 'fixed' : selectable.rehearsals.length > 0 ? 'selectable' : 'not-allowed';
        return { tenant, rehearsal, user, overrides: current?.rehearsal !== undefined ? current.overridePermission : 'none' };
    }

    async #overridePermissionFor(caller: SwitchingCaller, rehearsal: RehearsalDefinition): Promise<AvailabilityOverridePermission> {
        return this.development ? 'widen' : await this.policy.overridePermissionFor(caller, rehearsal);
    }

    #proven(proof: ForwardedRehearsalProof): RehearsalResolution {
        const rehearsal = proof.rehearsal === undefined ? undefined : this.rehearsals.get(proof.rehearsal);
        if (proof.rehearsal !== undefined && !rehearsal) return { accepted: false, refusal: RehearsalRefusal.Undeclared };
        const overridePermission = parseAvailabilityOverridePermission(proof.permission) ?? 'none';
        return { accepted: true, rehearsal, overrides: overridePermission === 'none' ? undefined : proof.overrides, overridePermission,
            trust: rehearsal || proof.overrides ? RehearsalTrust.Proof : RehearsalTrust.Default };
    }
}
