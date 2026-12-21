// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import type { ArcServer } from '../../ArcServer.js';
import { hasLocalization } from '../../localization/uiLanguage.js';
import { BadRequest } from '../../http/BadRequest.js';
import { getQuery } from '../../http/queryBinding.js';
import type { NativeRequestContext } from '../../http/NativeRequestContext.js';
import { correlation } from '../../execution/correlation.js';
import { TenantRequestError } from '../../tenancy/TenantRequestError.js';
import { RehearsalNotAllowed } from '../../rehearsals/RehearsalNotAllowed.js';
import { RehearsalMismatch } from '../../rehearsals/RehearsalMismatch.js';
import { callerIdentityNames, refuseBeforeBinding } from '../callerIdentity.js';
import { isObservableOperation } from './ObservableOperation.js';
import { originAllowed } from './originAllowed.js';
import { resolveConnectionContext } from './resolveConnectionContext.js';
import type { ResolvedConnectionContext } from './ResolvedConnectionContext.js';

/** Validate a host-authenticated upgrade before returning an HTTP 101. */
export async function prepareObservableUpgrade(server: ArcServer, request: Request,
    native?: NativeRequestContext): Promise<{ status: number; resolved?: ResolvedConnectionContext }> {
    const path = new URL(request.url).pathname;
    const operation = server.routes.get(path);
    if (!server.endpoints.has(path)) return { status: 404 };
    if (path !== '/.cratis/queries/ws' && (!operation || !isObservableOperation(operation)))
        return { status: 426 };
    // A coordinated shutdown has already closed tracked upgrades; a late 101 would never be joined.
    if (server.coordinatedShutdownStarted) return { status: 503 };
    const correlationId = correlation(request.headers.get(server.options.correlationId?.httpHeader ?? 'X-Correlation-ID'));
    try {
        if (!await originAllowed(request.headers.get('origin'), request, native, server.options))
            return { status: 403 };
        // The shared hub has no query at upgrade time, so tenancy and rehearsal are connection-level gates here.
        // Each Subscribe checks the marked query's caller identity before entering the query pipeline.
        const marked = operation && isObservableOperation(operation) ? operation.callerIdentities : undefined;
        const resolved = await resolveConnectionContext(server, request, native, true, marked);
        if (resolved.authenticationFailed) return { status: 401 };
        // Refused before tenancy and rehearsal: an unidentified caller is 403, never the tenant's 400.
        if (resolved.forbidden) return { status: 403 };
        if (path === '/.cratis/queries/ws' && !server.canAdmitObservableHubConnection(resolved.context))
            return { status: 503 };
        if (operation && isObservableOperation(operation)) {
            // An unidentified caller is refused before the query string is parsed: 403, never a 400.
            if (refuseBeforeBinding(operation.callerIdentities, resolved.context)) return { status: 403 };
            const localized = hasLocalization(resolved.context);
            getQuery(new URL(request.url), operation.schema, true, localized, localized, callerIdentityNames(operation.callerIdentities));
        }
        // Shutdown may have started while origin, authentication or tenancy were awaited.
        if (server.coordinatedShutdownStarted) return { status: 503 };
        return { status: 101, resolved };
    } catch (error) {
        if (error instanceof BadRequest) return { status: 400 };
        if (error instanceof TenantRequestError || error instanceof RehearsalNotAllowed || error instanceof RehearsalMismatch) return { status: error.status };
        try { await server.options.logger?.(error, correlationId); }
        catch { /* The HTTP rejection remains terminal when logging also fails. */ }
        return { status: 500 };
    }
}
