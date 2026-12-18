// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import { localizedExecution } from '../../localization/uiLanguage.js';
import { serverLocalization } from '../../localization/serverLocalization.js';
import type { ArcServer } from '../../ArcServer.js';
import type { ExecutionContext } from '../../execution/ExecutionContext.js';
import type { NativeRequestContext } from '../../http/NativeRequestContext.js';
import { bindRequestTransport } from '../../http/requestTransport.js';
import { Severity } from '../../validation/Severity.js';
import { authenticate, verifiedPrincipal } from '../../authentication/authenticate.js';
import { transformClaims } from '../../authentication/transformClaims.js';
import { correlation } from '../../execution/correlation.js';
import { resolveTenant } from '../../tenancy/resolveTenant.js';
import { admitRehearsal } from '../../rehearsals/admitRehearsal.js';
import { callerIdentityUnavailable } from '../callerIdentity.js';
import type { CallerIdentityBinding } from '../CallerIdentityBinding.js';
import type { ResolvedConnectionContext } from './ResolvedConnectionContext.js';

/** Match HTTP authentication, tenancy and correlation for an upgraded or hub connection. */
export async function resolveConnectionContext(server: ArcServer, request: Request, native?: NativeRequestContext, webSocket = false,
    callerIdentities?: readonly CallerIdentityBinding[]):
    Promise<ResolvedConnectionContext> {
    let initial: ExecutionContext = {
        correlationId: correlation(request.headers.get(server.options.correlationId?.httpHeader ?? 'X-Correlation-ID')),
        principal: undefined, tenantId: undefined, remoteAddress: native?.remoteAddress,
        signal: request.signal, allowedSeverity: Severity.Warning
    };
    const localization = serverLocalization.get(server);
    if (localization) initial = localizedExecution(initial, localization.select(request, webSocket));
    bindRequestTransport(request, native, server.forwardingHop);
    const authentication = await transformClaims(server.options.nativePrincipal
        ? { failed: false, principal: native?.principal === undefined ? undefined : verifiedPrincipal(native.principal) }
        : await authenticate(request, server.options.authentication ?? []), request,
        { ...server.options, report: reason => server.options.logger?.(new Error(reason), initial.correlationId) });
    if (authentication.failed) return { context: initial, authenticationFailed: true };
    // A query that reads the caller's identity refuses an unidentified caller before tenancy or rehearsals can answer first.
    const withPrincipal = { ...initial, principal: authentication.principal };
    if (callerIdentityUnavailable(callerIdentities, withPrincipal))
        return { context: withPrincipal, authenticationFailed: false, forbidden: true };
    const tenant = await resolveTenant(server.options, request, authentication.principal, native);
    const identified = { ...initial, principal: authentication.principal, tenantId: tenant };
    // Throws RehearsalNotAllowed: a connection asking for a rehearsal it may not use is refused like an HTTP request.
    const rehearsal = await admitRehearsal(server, request, identified);
    return { context: Object.freeze({ ...identified, rehearsal }), authenticationFailed: false };
}
