// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import type { Principal } from '../identity/Principal.js';

/** How a claims transformation ended. */
export enum ClaimsTransformationStatus { Transformed = 'transformed', Failed = 'failed' }

/**
 * The outcome of a claims transformation: the principal to use, or a refusal because the principal could not be
 * completed. A refusal makes the request not authenticated (401) and nothing continues with fewer roles than the
 * caller has. `reason` is for the server log and never reaches the caller.
 */
export type ClaimsTransformationResult =
    | { status: ClaimsTransformationStatus.Transformed; principal: Principal }
    | { status: ClaimsTransformationStatus.Failed; reason?: string };

/**
 * Enriches the authenticated principal before anything uses it.
 *
 * An authentication handler says who the caller is: the first handler that recognizes the request decides, and
 * handlers do not combine. A claims transformation is what the application adds on top of that, whichever handler
 * authenticated the caller: the roles it keeps in its own store, a tenant, a claim derived from another. It is the
 * counterpart of ASP.NET Core's `IClaimsTransformation` and of the claims transformation of Arc for .NET, Go,
 * Python, Kotlin and Elixir.
 *
 * Arc runs the transformations once per request, in the order of `claimsTransformations`, after a handler (or the
 * host, with `nativePrincipal`) authenticated the caller. They never run for an anonymous caller. Then the
 * `rolesProviders` run. A principal that is not authenticated when a transformation returns it refuses the request,
 * like a failed result. A thrown error is a 500, as anywhere else in application code.
 *
 * Arc caches nothing a transformation returns; the source it reads decides how fresh its answer is.
 */
export type ClaimsTransformation = (principal: Principal, request: Request) =>
    ClaimsTransformationResult | Promise<ClaimsTransformationResult>;

/** The principal to continue with. */
export function transformed(principal: Principal): ClaimsTransformationResult {
    return { status: ClaimsTransformationStatus.Transformed, principal };
}

/** Refuse the request because the principal could not be completed. */
export function transformationFailed(reason?: string): ClaimsTransformationResult {
    return { status: ClaimsTransformationStatus.Failed, ...(reason === undefined ? {} : { reason }) };
}
