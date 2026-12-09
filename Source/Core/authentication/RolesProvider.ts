// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.

/** How a roles provider ended. */
export enum RolesProviderStatus { Provided = 'provided', Failed = 'failed' }

/**
 * The outcome of a roles provider: the roles, or a refusal because they could not be determined. A refusal makes the
 * request not authenticated (401) rather than continuing with fewer roles than the caller has. `reason` is for the
 * server log and never reaches the caller.
 */
export type RolesProviderResult =
    | { status: RolesProviderStatus.Provided; roles: readonly string[] }
    | { status: RolesProviderStatus.Failed; reason?: string };

/**
 * Supplies the roles of an authenticated principal from the application's own source.
 *
 * The credential says who the caller is and may carry roles of its own (a token, forwarded claims). The roles an
 * application actually grants are its own business: a membership, an access projection, a directory. A roles
 * provider returns them, and Arc **adds** them to the roles the principal already has, without duplicates. Nothing
 * the credential said is removed.
 *
 * A roles provider is a claims transformation that only adds roles, so it runs at the same moments: once per request
 * after authentication. Providers run in the order of `rolesProviders`, after the `claimsTransformations`, and each
 * sees the roles the ones before added. Arc caches nothing a provider returns.
 */
export type RolesProvider = (principal: Readonly<{ id: string; name?: string; roles: readonly string[]; claims?: unknown }>,
    request: Request) => RolesProviderResult | Promise<RolesProviderResult>;

/** The roles to add. */
export function rolesProvided(roles: readonly string[]): RolesProviderResult {
    return { status: RolesProviderStatus.Provided, roles };
}

/** Refuse the request because the roles could not be determined. */
export function rolesFailed(reason?: string): RolesProviderResult {
    return { status: RolesProviderStatus.Failed, ...(reason === undefined ? {} : { reason }) };
}
