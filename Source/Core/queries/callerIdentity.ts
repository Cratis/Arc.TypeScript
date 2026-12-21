// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import type { ExecutionContext } from '../execution/ExecutionContext.js';
import type { Principal } from '../identity/Principal.js';
import type { CallerIdentityBinding } from './CallerIdentityBinding.js';
import type { CallerIdentityPart } from './CallerIdentityPart.js';
import { CallerIdentityUnavailable } from './CallerIdentityUnavailable.js';

const subject = 'sub';
const preferredUserName = 'preferred_username';

/** Request keys the host itself reads, so a caller-identity parameter may never share their canonical key. */
const reservedNames: readonly string[] = ['page', 'pageSize', 'sortBy', 'sortDirection', 'waitForFirstResult',
    'waitForFirstResultTimeout', 'tenantId', 'rehearsal', 'expectedRehearsal', 'purpose', '_cratisUiCulture', 'ui-culture',
    'culture', 'queryName', 'arguments', 'paging', 'sorting', 'transferMode', 'subscribe', 'connectionId', 'queryId', 'revision'];

/** The value exactly as the claim carries it; trimming only decides whether it is blank. */
function present(value: unknown): string | undefined {
    return typeof value === 'string' && value.trim().length ? value : undefined;
}

/** Fold spellings such as `caller_id`, `callerId` and `CALLER-ID` to one key, shared by runtime registration and proxy tooling. */
export const canonicalKey = (name: string): string => name.toLowerCase().replace(/[_-]/g, '');

const reservedKeys = new Set(reservedNames.map(canonicalKey));

/** Check a caller-identity declaration name. An invalid identifier returns undefined; otherwise the result includes whether its key is reserved. */
export function validateCallerIdentityName(name: unknown): { key: string; reserved: boolean } | undefined {
    if (typeof name !== 'string' || !/^[A-Za-z][A-Za-z0-9_]*$/.test(name)) return undefined;
    const key = canonicalKey(name);
    return { key, reserved: reservedKeys.has(key) };
}

function claimValue(principal: Principal, type: string): string | undefined {
    const values = principal.claimValues;
    if (values && Object.hasOwn(values, type)) return present(values[type]?.[0]);
    const claims = principal.claims;
    return claims !== null && typeof claims === 'object' && !Array.isArray(claims) && Object.hasOwn(claims, type)
        ? present((claims as Record<string, unknown>)[type]) : undefined;
}

/** Resolve one identity from the authenticated principal only: `sub`, never `principal.id`; blank counts as missing and the value is injected exactly as the claim carries it. */
export function resolveCallerIdentity(principal: Principal | undefined, part: CallerIdentityPart): string | undefined {
    if (!principal?.isAuthenticated) return undefined;
    if (part === 'id') return claimValue(principal, subject);
    return claimValue(principal, preferredUserName) ?? present(principal.name);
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

/** Canonical keys (declared and wire spelling alike) a request must never be able to supply. */
export function callerIdentityNames(bindings: readonly CallerIdentityBinding[] | undefined): readonly string[] {
    return bindings?.map(binding => canonicalKey(binding.name)) ?? [];
}

/** True when a request key is a caller-identity key in any spelling or casing. */
export function isCallerIdentityKey(names: readonly string[], key: string): boolean {
    return names.length > 0 && names.includes(canonicalKey(key));
}

/** Silently drop every request key that matches a caller-identity parameter, case-insensitively. */
export function withoutCallerIdentity(input: unknown, bindings: readonly CallerIdentityBinding[] | undefined): unknown {
    const names = callerIdentityNames(bindings);
    if (!names.length || input === null || typeof input !== 'object' || Array.isArray(input)) return input;
    const kept: Record<string, unknown> = Object.create(null);
    for (const [key, value] of Object.entries(input)) if (!isCallerIdentityKey(names, key)) kept[key] = value;
    return kept;
}

/** Registration-time rules; an unsupported declaration fails here, naming the parameter, and never fails open. */
export function assertCallerIdentity(label: string, bindings: readonly CallerIdentityBinding[] | undefined,
    argumentNames: readonly string[], tenantParameter = 'tenantId'): void {
    const seen = new Set<string>();
    const taken = new Set([...argumentNames, tenantParameter].map(canonicalKey));
    for (const binding of bindings ?? []) {
        const where = `Invalid caller identity parameter ${label}.${String(binding.name)}`;
        const extra = Object.keys(binding).filter(key => !['kind', 'name', 'part'].includes(key));
        if (extra.length) throw new Error(`${where}: unsupported option ${extra.join(', ')}`);
        const name = validateCallerIdentityName(binding.name);
        if (!name) throw new Error(`${where}: a valid parameter name is required`);
        if (binding.part !== 'id' && binding.part !== 'userName')
            throw new Error(`${where}: part must be 'id' or 'userName'`);
        if (seen.has(name.key)) throw new Error(`${where}: duplicate caller identity parameter`);
        if (name.reserved || taken.has(name.key)) throw new Error(`${where}: the name collides with an argument or a request key the host reads`);
        seen.add(name.key);
    }
}

/** True when the unidentified caller is refused before anything of the request is parsed (identity precedes availability, as in .NET queries). */
export function refuseBeforeBinding(bindings: readonly CallerIdentityBinding[] | undefined, context: ExecutionContext): boolean {
    return callerIdentityUnavailable(bindings, context);
}

/** Every property name a value exposes, own or inherited (getters included), short of the built-in root prototypes. */
function exposedKeys(value: object): Set<string | symbol> {
    const keys = new Set<string | symbol>();
    for (let level: object | null = value; level && level !== Object.prototype && level !== Function.prototype && level !== Array.prototype;
        level = Object.getPrototypeOf(level) as object | null) {
        for (const key of Reflect.ownKeys(level)) keys.add(key);
    }
    return keys;
}

/** True when a caller-identity marker is hidden anywhere inside a value, including behind inherited properties or getters. */
export function containsMarker(value: unknown, seen = new Set<unknown>()): boolean {
    if (value === null || typeof value !== 'object' || seen.has(value)) return false;
    seen.add(value);
    if ((value as { kind?: unknown }).kind === 'callerIdentity') return true;
    return [...exposedKeys(value)].some(key => {
        if (key === 'constructor' || key === '__proto__') return false;
        let item: unknown;
        try { item = Reflect.get(value, key); } catch { return false; }
        return containsMarker(item, seen);
    });
}
