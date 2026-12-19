// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import { z } from 'zod';
import type { ArcServer } from '../ArcServer.js';
import { IdentityDetailsWithRoles } from '../identity/IdentityDetailsWithRoles.js';
import type { Principal } from '../identity/Principal.js';
import type { ExecutionContext } from '../execution/ExecutionContext.js';
import type { NativeRequestContext } from './NativeRequestContext.js';
import type { RequestBindings } from './handleRequest.js';
import type { EndpointResponse } from './EndpointResponse.js';
import { observe } from '../execution/observability.js';
import { WellKnownTelemetryNames } from '../execution/WellKnownTelemetryNames.js';
import { utf8Bytes } from './utf8Bytes.js';
import { sourcesFor } from '../tenancy/sourcesFor.js';
import { TenantResolverType } from '../tenancy/TenantResolverType.js';
import { switchingCaller } from '../switching/SwitchingCaller.js';

// Unicode White_Space (not ECMAScript trim) and UTF-16 code-unit sorting match .NET's role union.
const blankRole = /^\p{White_Space}*$/u;

function displayRoles(principalRoles: readonly string[], extraRoles: readonly string[]): string[] {
    return [...new Set([...principalRoles, ...extraRoles].filter(role => role != null && !blankRole.test(role)))].sort();
}

/** Resolve the current identity and its client cookie in the provider's scope. */
export async function handleIdentity(server: ArcServer, bindings: RequestBindings, context: ExecutionContext,
    principal: Principal, native: NativeRequestContext | undefined, response: EndpointResponse): Promise<Response> {
    const json = await observe(WellKnownTelemetryNames.identityResolveSpan, context.correlationId, {}, () => bindings.runProvider(context, async () => {
        const result = await server.options.identityDetails!.provide(principal, context);
        const { details, roles } = result instanceof IdentityDetailsWithRoles ? result : { details: result, roles: [] };
        if (details === undefined) return undefined;
        const parsed = server.options.identityDetails!.schema!.parse(details);
        // The current rehearsal and what the caller can switch let the frontend show where it runs and what it may change.
        const identity = { id: principal.id, name: principal.name ?? '', isAuthenticated: true, isAuthorized: true,
            roles: displayRoles(principal.roles, roles), details: parsed, rehearsal: context.rehearsal?.rehearsal?.name ?? null,
            switching: await server.switching.describe(switchingCaller(principal, context.tenantId, context.correlationId), context.rehearsal) };
        const serialized = JSON.stringify(identity);
        // atob() in the existing client decodes bytes as Latin-1, not UTF-8.
        const cookieJson = serialized.replace(/[\u007f-\uffff]/g, character => `\\u${character.charCodeAt(0).toString(16).padStart(4, '0')}`);
        const cookie = `.cratis-identity=${btoa(cookieJson)}; Path=/; SameSite=Lax${native?.secure === true ? '; Secure' : ''}`;
        if (utf8Bytes(cookie) > 4096) throw new Error('Identity details too large');
        return { serialized, cookie };
    }));
    if (json === undefined) return response.send({ error: 'Forbidden' }, 403);
    return new Response(json.serialized, { status: 200, headers: new Headers({
        ...Object.fromEntries(response.headers), 'content-type': 'application/json; charset=utf-8', 'set-cookie': json.cookie
    }) });
}

/**
 * How a development tool presents the selected tenant and user: the header that selects the tenant (`null` when the
 * tenancy options do not select it by a header), whether the headers carry the identity, and the headers to send.
 */
export function developmentContext(server: ArcServer): Record<string, unknown> {
    const tenancy = server.options.tenancy;
    const header = tenancy?.httpHeader ?? 'x-cratis-tenant-id';
    const byHeader = !tenancy?.resolve && (!tenancy || sourcesFor(tenancy).includes(TenantResolverType.Header));
    const development = server.options.developmentContext;
    return {
        tenantHeader: byHeader && header.trim().length > 0 ? header : null,
        replaceIdentityHeaders: development?.replaceIdentityHeaders === true,
        headers: (development?.headers ?? []).filter(item => item.name.trim().length > 0)
            .map(item => ({ name: item.name, value: item.value ?? '', description: item.description ?? '' }))
    };
}

/** Serve validated development users or tenants from configured providers. */
export async function handleDiscovery(server: ArcServer, bindings: RequestBindings, path: string,
    context: ExecutionContext, response: EndpointResponse): Promise<Response> {
    if (path === '/.cratis/context') return response.send(developmentContext(server), 200);
    const provider = path === '/.cratis/users' ? server.options.developmentUsers : server.options.developmentTenants;
    if (!provider) return response.send([], 200);
    const json = await bindings.runProvider(context, async () => {
        const providers = Array.isArray(provider) ? provider : [provider];
        const values: unknown = (await Promise.all(providers.map(provide => provide(context)))).flat();
        const schema = path === '/.cratis/users'
            ? z.array(z.object({ microsoftIdentity: z.object({ identityProvider: z.string().max(256), userId: z.string().max(256),
                userDetails: z.string().max(256), userRoles: z.array(z.string().max(256)).max(64),
                claims: z.array(z.object({ typ: z.string().max(256), val: z.string().max(256) })).max(64) }),
                details: z.unknown().optional() })).max(100)
            : z.array(z.object({ id: z.string().max(256), name: z.string().max(256) })).max(100);
        const serialized = JSON.stringify(schema.parse(values));
        if (utf8Bytes(serialized) > 32 * 1024) throw new Error('Discovery output too large');
        return serialized;
    });
    return new Response(json, { status: 200, headers: new Headers({
        ...Object.fromEntries(response.headers), 'content-type': 'application/json; charset=utf-8'
    }) });
}
