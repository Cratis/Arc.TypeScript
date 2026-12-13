// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import type { ArcOptions } from '../ArcOptions.js';
import type { Principal } from '../identity/Principal.js';
import type { NativeRequestContext } from '../http/NativeRequestContext.js';
import { checkForwardedCallerTenant } from '../authentication/forwardedIdentity/v2/ForwardedCallerTenant.js';
import { resolveConfiguredTenant } from './resolveConfiguredTenant.js';
import { tenantId } from './tenantId.js';

async function resolve(options: ArcOptions, request: Request, principal: Principal | undefined,
    native?: NativeRequestContext): Promise<string | undefined> {
    if (options.tenancy?.resolve) return options.tenancy.resolve(request, principal);
    const header = options.tenancy?.httpHeader ?? 'x-cratis-tenant-id';
    if (!options.tenancy) return request.headers.get(header) ?? undefined;
    const resolved = resolveConfiguredTenant(request, principal, native, options.tenancy, header);
    return resolved === undefined ? undefined : tenantId(resolved);
}

/**
 * Resolve a request tenant consistently for HTTP and observable connections. A caller verified from a signed forwarded
 * identity v2 envelope must resolve exactly the tenant it was verified for.
 * @throws {@link TenantRequestError} when the tenant is invalid, not a member's, or not the verified v2 caller's.
 */
export async function resolveTenant(options: ArcOptions, request: Request, principal: Principal | undefined,
    native?: NativeRequestContext): Promise<string | undefined> {
    const tenant = await resolve(options, request, principal, native);
    checkForwardedCallerTenant(request, tenant, options.tenancy !== undefined && !options.tenancy.resolve);
    return tenant;
}
