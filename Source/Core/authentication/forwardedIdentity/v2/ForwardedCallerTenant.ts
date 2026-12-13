// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import { TenantRequestError } from '../../../tenancy/TenantRequestError.js';
import { isBlank } from './wireValues.js';

const verified = new WeakMap<Request, { readonly tenant?: string }>();

/** @internal Record the tenant a v2 caller was verified for; undefined for a tenantless caller. */
export function recordForwardedCallerTenant(request: Request, tenant: string | undefined): void {
    verified.set(request, Object.freeze({ tenant }));
}

/** @internal Forget the tenant recorded for a request, before it is authenticated again. */
export function clearForwardedCallerTenant(request: Request): void {
    verified.delete(request);
}

/**
 * @internal Refuse a v2 caller whose verified tenant is not the tenant the request resolved, as Arc on .NET's verified-caller
 * builder refuses it (`TenantMismatch`, 401): a tenantless caller needs a request without a tenant, and a tenant caller needs
 * exactly that tenant.
 * @param normalized Whether resolution lowercased the tenant, as configured tenancy does; the verified one is compared the same way.
 * @throws {@link TenantRequestError} with 401 on a mismatch.
 */
export function checkForwardedCallerTenant(request: Request, resolved: string | undefined, normalized: boolean): void {
    const caller = verified.get(request);
    if (!caller) return;
    const tenant = caller.tenant;
    const matches = tenant === undefined
        ? resolved === undefined
        : !isBlank(tenant) && resolved === (normalized ? tenant.toLowerCase() : tenant);
    if (!matches) throw new TenantRequestError(401);
}
