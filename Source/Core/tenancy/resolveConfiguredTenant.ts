// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import { TenantResolverType } from './TenantResolverType.js';
import type { Principal } from '../identity/Principal.js';
import type { TenancyOptions } from './TenancyOptions.js';
import type { NativeRequestContext } from '../http/NativeRequestContext.js';
import { tenantId, tenantLabel } from './tenantId.js';
import { validDomain } from './validDomain.js';
import { TenantRequestError } from './TenantRequestError.js';
import { sourcesFor } from './sourcesFor.js';

function ownClaim(principal: Principal | undefined, name: string): unknown {
    const claims = principal?.isAuthenticated ? principal.claims : undefined;
    return claims !== null && typeof claims === 'object' && !Array.isArray(claims) && Object.hasOwn(claims, name)
        ? (claims as Record<string, unknown>)[name] : undefined;
}

function isTenantMember(principal: Principal | undefined, claim: string, tenant: string): boolean {
    const claimValues = principal?.isAuthenticated ? principal.claimValues : undefined;
    const memberships = claimValues && Object.hasOwn(claimValues, claim) ? claimValues[claim] ?? [] : [ownClaim(principal, claim)];
    return memberships.some(value => typeof value === 'string' && value.length > 0 &&
        value.split(',').some(member => member.trim().toLowerCase() === tenant));
}

export function resolveConfiguredTenant(request: Request, principal: Principal | undefined, native: NativeRequestContext | undefined, options: TenancyOptions, header: string): string | undefined {
    const url = new URL(request.url);
    let selected: string | undefined;
    for (const source of sourcesFor(options)) {
        if (source === TenantResolverType.Header) selected = request.headers.get(header) ?? undefined;
        if (source === TenantResolverType.Query) selected = url.searchParams.get(options.queryParameter ?? 'tenantId') ?? undefined;
        if (source === TenantResolverType.Fixed ||
            source === TenantResolverType.Development) selected = options.fixedTenantId ?? 'development';
        if (source === TenantResolverType.Claim) {
            const value = ownClaim(principal, options.claimType ?? 'tenant_id');
            if (value !== undefined && typeof value !== 'string') throw new TenantRequestError(400);
            selected = value;
        }
        if (source === TenantResolverType.Subdomain && native?.authority) {
            const host = native.authority.toLowerCase();
            const suffix = `.${options.baseDomain}`;
            if (validDomain(host) && host.endsWith(suffix)) {
                const candidate = host.slice(0, -suffix.length);
                if (tenantLabel.test(candidate)) selected = candidate;
            }
        }
        if (selected !== undefined && selected !== '') break;
    }
    if (selected !== undefined && selected !== '') selected = tenantId(selected);
    else selected = undefined;
    if (!selected && options.required) throw new TenantRequestError(400);
    if (selected && options.membershipClaim && !isTenantMember(principal, options.membershipClaim, selected))
        throw new TenantRequestError(403);
    return selected;
}
