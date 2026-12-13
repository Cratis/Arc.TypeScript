// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import type { Principal } from '../identity/Principal.js';

/** The caller a switching decision is taken for. */
export interface SwitchingCaller {
    /** The authenticated caller, if any. */
    readonly principal: Principal | undefined;
    /** The tenant the request runs for, resolved on first use; tenant grants count towards the caller's audiences. */
    tenant(): Promise<string | undefined>;
    /** The correlation id of the request. */
    readonly correlationId?: string;
}

/** A caller whose tenant is already known. */
export const switchingCaller = (principal: Principal | undefined, tenantId?: string, correlationId?: string): SwitchingCaller =>
    ({ principal, tenant: () => Promise.resolve(tenantId), correlationId });
