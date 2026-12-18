// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import type { Principal } from '../identity/Principal.js';
import { verifiedPrincipal } from './authenticate.js';
import { ClaimsTransformationStatus, type ClaimsTransformation } from './ClaimsTransformation.js';
import { RolesProviderStatus, type RolesProvider } from './RolesProvider.js';

export interface ClaimsTransformationOptions {
    readonly claimsTransformations?: readonly ClaimsTransformation[];
    readonly rolesProviders?: readonly RolesProvider[];
    /** Told why a step could not complete the principal, so the server log can say. Never sent to the caller. */
    readonly report?: (reason: string) => void;
}

type Authentication = { principal?: Principal; failed: boolean };

function withoutStaleClaimValues(previous: Principal, candidate: Principal): Principal {
    // A transformation that replaces claims must explicitly supply a new view, not keep stale grants via spread.
    if (candidate?.claimValues === undefined) return candidate;
    return candidate.claims !== previous.claims && candidate.claimValues === previous.claimValues
        ? { ...candidate, claimValues: undefined } : candidate;
}

/**
 * Applies the claims transformations and then the roles providers to an authenticated principal.
 *
 * Does nothing for an anonymous caller or a request that already failed authentication. A step that cannot complete
 * the principal fails the request, so a caller never continues with fewer roles than they have.
 */
export async function transformClaims(authentication: Authentication, request: Request,
    options: ClaimsTransformationOptions): Promise<Authentication> {
    const transformations = options.claimsTransformations ?? [];
    const providers = options.rolesProviders ?? [];
    if (authentication.failed || authentication.principal?.isAuthenticated !== true ||
        (transformations.length === 0 && providers.length === 0)) return authentication;

    let principal: Principal = authentication.principal;
    for (const transformation of transformations) {
        const result = await transformation(principal, request);
        if (result.status === ClaimsTransformationStatus.Failed) return refused(options, result.reason ?? 'claims transformation could not complete the principal');
        if (result.status !== ClaimsTransformationStatus.Transformed) throw new Error('Claims transformation returned an unknown outcome');
        const next = authenticatedOrUndefined(withoutStaleClaimValues(principal, result.principal));
        if (next === undefined) return refused(options, 'claims transformation returned a principal that is not authenticated');
        principal = next;
    }
    for (const provider of providers) {
        const result = await provider(principal, request);
        if (result.status === RolesProviderStatus.Failed) return refused(options, result.reason ?? 'roles provider could not determine the roles');
        if (result.status !== RolesProviderStatus.Provided) throw new Error('Roles provider returned an unknown outcome');
        if (!Array.isArray(result.roles) || result.roles.some(role => typeof role !== 'string')) return refused(options, 'roles provider returned roles that are not strings');
        principal = verifiedPrincipal({ ...principal, roles: [...new Set([...principal.roles, ...result.roles])] });
    }
    return { failed: false, principal };
}

function refused(options: ClaimsTransformationOptions, reason: string): Authentication {
    options.report?.(reason);
    return { failed: true };
}

function authenticatedOrUndefined(principal: Principal): Principal | undefined {
    if (principal?.isAuthenticated !== true) return undefined;
    try {
        return verifiedPrincipal(principal);
    } catch {
        return undefined;
    }
}
