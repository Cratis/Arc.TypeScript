// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import { localizedExecution } from '../localization/uiLanguage.js';
import { serverLocalization } from '../localization/serverLocalization.js';
import { observe } from '../execution/observability.js';
import { WellKnownTelemetryNames } from '../execution/WellKnownTelemetryNames.js';
import type { ArcServer } from '../ArcServer.js';
import type { NativeRequestContext } from './NativeRequestContext.js';
import type { NativeRequestTransport } from './NativeRequestTransport.js';
import { bindRequestTransport } from './requestTransport.js';
import type { Operation } from './Operation.js';
import type { CommandResult } from '../commands/CommandResult.js';
import type { ExecutionContext } from '../execution/ExecutionContext.js';
import { callerIdentityUnavailable } from '../queries/callerIdentity.js';
import type { QueryOptions } from '../queries/QueryOptions.js';
import type { QueryResult } from '../queries/QueryResult.js';
import type { ObservableQuerySession } from '../queries/observable/ObservableQuerySession.js';
import { TenantRequestError } from '../tenancy/TenantRequestError.js';
import { resolveTenant } from '../tenancy/resolveTenant.js';
import { commandResult } from '../commands/createCommandResult.js';
import { queryResult } from '../queries/createQueryResult.js';
import { malformed } from './malformed.js';
import { allowedSeverity } from '../validation/allowedSeverity.js';
import { authenticate, verifiedPrincipal } from '../authentication/authenticate.js';
import { transformClaims } from '../authentication/transformClaims.js';
import { correlation } from '../execution/correlation.js';
import { Severity } from '../validation/Severity.js';
import { requestContext } from '../execution/RequestContextStore.js';
import { authorizationRequirements } from '../authorization/authorizationRequirements.js';
import { ObservableSubscriptionLimitError } from '../queries/observable/ObservableSubscriptionLimitError.js';
import { EndpointResponse } from './EndpointResponse.js';
import { handleIntrospection } from './handleIntrospection.js';
import { handleIdentity, handleDiscovery } from './handleIdentity.js';
import { handleOperation } from './handleOperation.js';
import { handleRehearsalDiscovery, handleSelectableRehearsals } from './handleRehearsals.js';
import { admitRehearsal } from '../rehearsals/admitRehearsal.js';
import { RehearsalHeaders } from '../rehearsals/RehearsalHeaders.js';
import { RehearsalNotAllowed } from '../rehearsals/RehearsalNotAllowed.js';
import { RehearsalMismatch } from '../rehearsals/RehearsalMismatch.js';
import { rehearsalRefusalWireForm } from '../rehearsals/RehearsalRefusal.js';
import { RehearsalRoutes } from '../rehearsals/RehearsalRoutes.js';
import { AuditTelemetry } from '../auditing/AuditTelemetry.js';
import { trace } from '@opentelemetry/api';

/** Bind HTTP handling to the server's execution scopes and observable sessions. */
export interface RequestBindings {
    readonly identitySchema: Record<string, unknown> | undefined;
    hubHttp(request: Request, native?: RoutedRequest['native'], transport?: NativeRequestTransport): Promise<Response>;
    runProvider<T>(context: ExecutionContext, callback: () => T | Promise<T>): Promise<T>;
    runScoped(operation: Operation, input: unknown, context: ExecutionContext, options?: QueryOptions): Promise<CommandResult | QueryResult>;
    validateCommand(operation: Operation, input: unknown, context: ExecutionContext): Promise<CommandResult>;
    openSession(name: string, input: unknown, context: ExecutionContext, options: QueryOptions | undefined,
        admission: 'subscription' | 'snapshot'): Promise<ObservableQuerySession>;
    reserveSession(session: ObservableQuerySession, context: ExecutionContext): void;
}

function logError(server: ArcServer, correlationId: string): (error: unknown) => Promise<boolean> {
    let loggingFailed = false;
    return async error => {
        if (loggingFailed) return false;
        try {
            await server.options.logger?.(error, correlationId);
            return true;
        } catch {
            loggingFailed = true;
            return false;
        }
    };
}

interface RoutedRequest {
    server: ArcServer;
    bindings: RequestBindings;
    request: Request;
    native?: NativeRequestContext | (() => NativeRequestContext | Promise<NativeRequestContext>);
    path: string;
    operation?: Operation;
    response: EndpointResponse;
    correlationId: string;
    language?: string;
}

async function executeRequest({ server, bindings, request, native, path, operation, response, correlationId, language }: RoutedRequest): Promise<Response | null> {
    const introspection = !operation;
    if (introspection && request.method !== 'GET') return response.methodNotAllowed('GET');
    const isIdentity = path === '/.cratis/me';
    const isSelection = path === RehearsalRoutes.selectable;
    const isDiscovery = introspection && !isIdentity && !isSelection;
    const isRehearsalDiscovery = path === RehearsalRoutes.rehearsals || path === RehearsalRoutes.availabilityModel;
    const isProviderDiscovery = isRehearsalDiscovery || path === '/.cratis/users' || path === '/.cratis/tenants' || path === '/.cratis/context';
    const discoveryAccess = server.discoveryAccess;
    if (isDiscovery) response.headers.set('cache-control', 'no-store');
    // A request asking for a rehearsal is always admitted first, so one it may not use is refused, never ignored.
    if (isDiscovery && !discoveryAccess.requireAuthentication && !isProviderDiscovery && !request.headers.has(RehearsalHeaders.rehearsal))
        return handleIntrospection(server, bindings, path, response);
    const allowed = server.endpoints.get(path)!;
    const methodAllowed = operation?.kind === 'command' ? request.method === 'POST' :
        request.method === 'GET' || (request.method === 'QUERY' && server.options.generatedApis?.enableQueryHttpMethod !== false);
    if (!methodAllowed) return response.methodNotAllowed(allowed);
    if (request.method === 'QUERY' || isIdentity) response.headers.set('cache-control', 'no-store');
    let context: ExecutionContext = { correlationId, principal: undefined, tenantId: undefined, signal: request.signal,
        allowedSeverity: operation?.kind === 'command' ? clientAllowedSeverity(request.headers.get('X-Allowed-Severity')) : Severity.Warning };
    if (language !== undefined) context = localizedExecution(context, language);
    const logFailure = logError(server, correlationId);
    const serverFailure = (): Response => !operation ? response.send({ error: 'An unexpected error occurred' }, 500) :
        response.send(operation.kind === 'command' ? commandResult(context, { exceptionMessages: ['An unexpected error occurred'] }) :
            queryResult(context, { exceptionMessages: ['An unexpected error occurred'] }), 500);
    try {
        const trustedNative = typeof native === 'function' ? await native() : native;
        bindRequestTransport(request, trustedNative, server.forwardingHop);
        const declarations = authorizationRequirements(operation?.authorization);
        const schemes = [...new Set(declarations.flatMap(item => item.schemes ?? []))];
        const authentication = await transformClaims(server.options.nativePrincipal
            ? { failed: false, principal: trustedNative?.principal === undefined ? undefined : verifiedPrincipal(trustedNative.principal) }
            : await authenticate(request, schemes.length
                ? schemes.map(name => server.options.authenticationSchemes![name]!) : server.options.authentication ?? [],
                schemes.length ? schemes : undefined), request,
            { ...server.options, report: reason => void logFailure(new Error(reason)) });
        // A query that reads the caller's identity refuses an unidentified caller first (as .NET does for queries): before the
        // generic anonymous challenge, tenant resolution and availability, so the answer is always 403 and nothing runs.
        if (!authentication.failed && operation?.kind === 'query' &&
            callerIdentityUnavailable(operation.callerIdentities, { principal: authentication.principal } as ExecutionContext))
            return response.send(queryResult(context, { isAuthorized: false }), 403);
        if (authentication.failed || ((server.options.nativePrincipal || server.options.authentication?.length || schemes.length) &&
            !operation?.authorization?.anonymous &&
            declarations.some(item => item.authenticated || item.roles?.length || item.policy || item.schemes?.length) &&
            !authentication.principal?.isAuthenticated)) {
            if (!operation) return response.send({ error: 'Unauthorized' }, 401);
            const result = operation.kind === 'command' ? commandResult(context, { isAuthorized: false }) :
                queryResult(context, { isAuthorized: false });
            return response.send(result, 401);
        }
        if (isDiscovery && discoveryAccess.requireAuthentication) {
            if (!authentication.principal?.isAuthenticated) return response.send({ error: 'Unauthorized' }, 401);
            if (discoveryAccess.roles.length && !discoveryAccess.roles.some(role => authentication.principal!.roles.includes(role)))
                return response.send({ error: 'Forbidden' }, 403);
        }
        if (isSelection && !authentication.principal?.isAuthenticated) return response.send({ error: 'Unauthorized' }, 401);
        let resolvingTenant: Promise<string | undefined> | undefined;
        // The tenant is resolved once, when the rehearsal's gates first need the caller's tenant grants or after admission.
        const tenantOnce = (): Promise<string | undefined> =>
            resolvingTenant ??= resolveTenant(server.options, request, authentication.principal, trustedNative);
        const rehearsal = await admitRehearsal(server, request, { ...context, principal: authentication.principal }, tenantOnce);
        if (isDiscovery && !isProviderDiscovery) return handleIntrospection(server, bindings, path, response);
        if (isIdentity && !authentication.principal) return response.send({ error: 'Unauthorized' }, 401);
        const tenant = await tenantOnce();
        if (tenant !== undefined) trace.getActiveSpan()?.setAttribute(AuditTelemetry.tenant, tenant);
        context = Object.freeze({ ...context, principal: authentication.principal, tenantId: tenant,
            remoteAddress: trustedNative?.remoteAddress, rehearsal });
        return await requestContext.run(context, async () => {
            try {
                if (isIdentity) return await handleIdentity(server, bindings, context, authentication.principal!, trustedNative, response);
                if (isSelection) return await handleSelectableRehearsals(server, request, context, response);
                if (isRehearsalDiscovery) return await handleRehearsalDiscovery(server, path, context, response);
                if (isDiscovery) return await handleDiscovery(server, bindings, path, context, response);
                if (!operation) return null;
                return await handleOperation(server, bindings, operation, request, context, response, logFailure, serverFailure);
            } catch (error) {
                if (error instanceof ObservableSubscriptionLimitError) return response.send(queryResult(context, {
                    exceptionMessages: ['Service temporarily unavailable']
                }), 503, { 'retry-after': '1' });
                await logFailure(error);
                return serverFailure();
            }
        });
    } catch (error) {
        // Every refused request answers the same body as Arc on .NET, commands and queries included.
        if (error instanceof RehearsalNotAllowed) return response.send({ refusal: rehearsalRefusalWireForm(error.refusal) }, 403);
        if (error instanceof RehearsalMismatch) return response.send(error.body, error.status);
        if (error instanceof TenantRequestError) {
            const refused = error.status !== 400;
            if (!operation) return response.send({ error: error.status === 403 ? 'Forbidden' : error.status === 401 ? 'Unauthorized' : 'Invalid tenant request' },
                error.status);
            return response.send(operation.kind === 'command'
                ? commandResult(context, refused ? { isAuthorized: false } : { validationResults: malformed(context) })
                : queryResult(context, refused ? { isAuthorized: false } : { validationResults: malformed(context) }), error.status);
        }
        await logFailure(error);
        return serverFailure();
    }
}

function clientAllowedSeverity(value: string | null): Severity {
    const requested = allowedSeverity(value);
    return requested === Severity.Error ? Severity.Warning : requested;
}

/** Dispatch a request to a registered endpoint without claiming unrelated routes. */
export async function handleRequest(server: ArcServer, bindings: RequestBindings, request: Request,
    native?: RoutedRequest['native'], transport?: NativeRequestTransport): Promise<Response | null> {
    const path = new URL(request.url).pathname;
    if (!server.endpoints.has(path)) return null;
    const localization = serverLocalization.get(server);
    const language = localization?.select(request);
    const result = await dispatchRequest(server, bindings, request, path, native, language, transport);
    if (result && localization && language !== undefined) localization.applyHeaders(result.headers, language);
    return result;
}

async function dispatchRequest(server: ArcServer, bindings: RequestBindings, request: Request, path: string,
    native?: RoutedRequest['native'], language?: string, transport?: NativeRequestTransport): Promise<Response | null> {
    if (path === '/.cratis/queries/ws') return new Response(null, { status: 426, headers: { upgrade: 'websocket' } });
    if (path === '/.cratis/queries/sse' || path === '/.cratis/queries/sse/subscribe' || path === '/.cratis/queries/sse/unsubscribe')
        return bindings.hubHttp(request, native, transport);
    const operation = server.routes.get(path);
    const header = server.options.correlationId?.httpHeader ?? 'X-Correlation-ID';
    const correlationId = correlation(request.headers.get(header));
    const response = new EndpointResponse(new Headers({ [header]: correlationId }));
    return observe(WellKnownTelemetryNames.httpHandleSpan, correlationId, { 'http.request.method': request.method,
        'http.route': operation?.route ?? path },
    () => executeRequest({ server, bindings, request, native, path, operation, response, correlationId, language }),
    undefined, result => result !== null && result.status >= 500);
}
