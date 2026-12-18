// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
/**
 * The caller a request runs for. In an on-behalf session, `actor` is the identity acting on behalf of the caller, such as a
 * support person; authorization always evaluates the caller, never the actor.
 */
export type Principal = Readonly<{
    id: string;
    name?: string;
    roles: readonly string[];
    isAuthenticated: boolean;
    claims?: unknown;
    /** All values by claim type when provided by the authenticator, including repeated forwarded claims. */
    claimValues?: Readonly<Record<string, readonly string[]>>;
    scheme?: string;
    actor?: Principal;
}>;
