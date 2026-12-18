// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import type { ExecutionContext } from '../execution/ExecutionContext.js';
import type { Principal } from '../identity/Principal.js';
import type { CallerIdentityBinding } from './CallerIdentityBinding.js';
import type { CallerIdentityPart } from './CallerIdentityPart.js';
import { CallerIdentityUnavailable } from './CallerIdentityUnavailable.js';

const subject = 'sub';
const preferredUserName = 'preferred_username';

/** Request keys the host itself reads, so a caller-identity parameter may never share their name (compared case-insensitively). */
const reservedNames: readonly string[] = ['page', 'pageSize', 'sortBy', 'sortDirection', 'waitForFirstResult',
    'waitForFirstResultTimeout', 'tenantId', 'rehearsal', 'expectedRehearsal', 'purpose', '_cratisUiCulture', 'ui-culture',
    'culture', 'queryName', 'arguments', 'paging', 'sorting', 'transferMode', 'subscribe', 'connectionId', 'queryId', 'revision'];

function trimmed(value: unknown): string | undefined {
    if (typeof value !== 'string') return undefined;
    const text = value.trim();
    return text.length ? text : undefined;
}

function claimValue(principal: Principal, type: string): string | undefined {
    const values = principal.claimValues;
    if (values && Object.hasOwn(values, type)) return trimmed(values[type]?.[0]);
    const claims = principal.claims;
    return claims !== null && typeof claims === 'object' && !Array.isArray(claims) && Object.hasOwn(claims, type)
        ? trimmed((claims as Record<string, unknown>)[type]) : undefined;
}

/** Resolve one identity from the authenticated principal only: `sub`, never `principal.id`; blank counts as missing. */
export function resolveCallerIdentity(principal: Principal | undefined, part: CallerIdentityPart): string | undefined {
    if (!principal?.isAuthenticated) return undefined;
    if (part === 'id') return claimValue(principal, subject);
    return claimValue(principal, preferredUserName) ?? trimmed(principal.name);
}

/** True when any declared caller-identity parameter has no usable identity: the query is unauthorized. */
export function callerIdentityUnavailable(bindings: readonly CallerIdentityBinding[] | undefined, context: ExecutionContext): boolean {
    return !!bindings?.some(binding => resolveCallerIdentity(context.principal, binding.part) === undefined);
}

/** Resolve one identity, or throw {@link CallerIdentityUnavailable}. */
export function requireCallerIdentity(binding: CallerIdentityBinding, context: ExecutionContext): string {
    const value = resolveCallerIdentity(context.principal, binding.part);
    if (value === undefined) throw new CallerIdentityUnavailable();
    return value;
}

/** Lowercase names a request must never be able to supply. */
export function callerIdentityNames(bindings: readonly CallerIdentityBinding[] | undefined): readonly string[] {
    return bindings?.map(binding => binding.name.toLowerCase()) ?? [];
}

/** Silently drop every request key that matches a caller-identity parameter, case-insensitively. */
export function withoutCallerIdentity(input: unknown, bindings: readonly CallerIdentityBinding[] | undefined): unknown {
    const names = callerIdentityNames(bindings);
    if (!names.length || input === null || typeof input !== 'object' || Array.isArray(input)) return input;
    const kept: Record<string, unknown> = Object.create(null);
    for (const [key, value] of Object.entries(input)) if (!names.includes(key.toLowerCase())) kept[key] = value;
    return kept;
}

/** Registration-time rules; an unsupported declaration fails here, naming the parameter, and never fails open. */
export function assertCallerIdentity(label: string, bindings: readonly CallerIdentityBinding[] | undefined,
    argumentNames: readonly string[], tenantParameter = 'tenantId'): void {
    const seen = new Set<string>();
    const taken = new Set([...argumentNames, ...reservedNames, tenantParameter].map(name => name.toLowerCase()));
    for (const binding of bindings ?? []) {
        const where = `Invalid caller identity parameter ${label}.${String(binding.name)}`;
        const extra = Object.keys(binding).filter(key => !['kind', 'name', 'part'].includes(key));
        if (extra.length) throw new Error(`${where}: unsupported option ${extra.join(', ')}`);
        if (typeof binding.name !== 'string' || !/^[A-Za-z][A-Za-z0-9_]*$/.test(binding.name))
            throw new Error(`${where}: a valid parameter name is required`);
        if (binding.part !== 'id' && binding.part !== 'userName')
            throw new Error(`${where}: part must be 'id' or 'userName'`);
        const folded = binding.name.toLowerCase();
        if (seen.has(folded)) throw new Error(`${where}: duplicate caller identity parameter`);
        if (taken.has(folded)) throw new Error(`${where}: the name collides with an argument or a request key the host reads`);
        seen.add(folded);
    }
}

/**
 * True when the unidentified caller is refused before anything of the request is parsed. Availability is decided before
 * authorization (as in .NET), so with availability configured the refusal is deferred to the shared query pipeline,
 * which decides availability first and then refuses the identity; the query is never invoked either way.
 */
export function refuseBeforeBinding(bindings: readonly CallerIdentityBinding[] | undefined, context: ExecutionContext,
    availabilityConfigured: boolean): boolean {
    return !availabilityConfigured && callerIdentityUnavailable(bindings, context);
}
