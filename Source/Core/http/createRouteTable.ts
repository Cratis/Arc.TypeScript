// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import { z } from 'zod';
import type { ArcOptions } from '../ArcOptions.js';
import type { DiscoveryAccess } from '../introspection/DiscoveryAccess.js';
import type { Operation } from './Operation.js';
import type { CommandResult } from '../commands/CommandResult.js';
import type { QueryResult } from '../queries/QueryResult.js';
import { fullyQualifiedName } from './fullyQualifiedName.js';
import type { ExecutionContext } from '../execution/ExecutionContext.js';
import type { ObservableSource } from '../queries/observable/ObservableSource.js';
import type { QueryHealthSnapshot } from '../queries/observable/QueryHealthSnapshot.js';
import { inspectClientInput, inspectClientQueryInput } from '../introspection/ClientManifest.js';
import { commandOperation } from '../commands/runCommandOperation.js';
import { queryOperation } from '../queries/queryOperation.js';
import { observableOperation } from '../queries/observable/ObservableOperation.js';
import { authorizationRequirements, validateAuthorization } from '../authorization/authorizationRequirements.js';
import { InvalidAuthorizationConfiguration } from '../authorization/InvalidAuthorizationConfiguration.js';
import type { AvailabilityService } from '../availability/AvailabilityService.js';
import type { AvailableParts } from '../availability/AvailabilitySource.js';
import { withoutCallerIdentity, assertCallerIdentity, callerIdentityUnavailable } from '../queries/callerIdentity.js';
import { AvailabilityFailure, type Part } from '../availability/engine.js';
import { commandResult } from '../commands/createCommandResult.js';
import { queryResult } from '../queries/createQueryResult.js';
import { RehearsalRoutes } from '../rehearsals/RehearsalRoutes.js';
import { Switching } from '../switching/Switching.js';

const kebab = (value: string): string => value.replace(/([A-Z]+)([A-Z][a-z])/g, '$1-$2').replace(/([a-z0-9])([A-Z])/g, '$1-$2').replace(/_/g, '-').toLowerCase();

function explicitRoute(operation: { path?: string }): string {
    if (!/^\/(?!\/)[a-zA-Z0-9/_-]+\/?$/.test(operation.path!) || operation.path!.includes('..')) throw new Error('Unsafe Arc path');
    return operation.path!.replace(/\/$/, '') || '/';
}

/** Resolve the HTTP path shared by model-bound operations and generated clients; explicit paths take precedence. */
export function routeFor(operation: { namespace?: string; routeNamespace?: string; name: string; path?: string }, prefix: string, skip: number, includeName: boolean): string {
    const location = operation.routeNamespace ?? operation.namespace;
    const segments = location ? location.split('.') : [];
    for (const segment of [...segments, operation.name]) if (!/^[a-zA-Z][a-zA-Z0-9_]*$/.test(segment)) throw new Error('Unsafe Arc name');
    if (operation.path) return explicitRoute(operation);
    return '/' + [prefix, ...segments.slice(skip).map(kebab), ...(includeName ? [kebab(operation.name)] : [])].filter(Boolean).join('/');
}
/** Keep the operation name unless omission was requested and the route namespace is unambiguous. */
export function includeRouteName(item: { namespace?: string; routeNamespace?: string }, items: readonly { namespace?: string; routeNamespace?: string }[], skip: number, includeName = true): boolean {
    return includeName || items.filter(other => (other.routeNamespace ?? other.namespace ?? '').split('.').slice(skip).join('.') ===
        (item.routeNamespace ?? item.namespace ?? '').split('.').slice(skip).join('.')).length > 1;
}
/** What the route table needs of availability: the service to gate with, and the source of the observable endpoint. */
export interface AvailabilityHooks {
    readonly service: () => AvailabilityService | undefined;
    readonly observe: (context: ExecutionContext, question: { part?: string; arguments?: unknown }) => ObservableSource<AvailableParts>;
}

const jsonObject = (value: string | undefined): boolean => {
    if (value === undefined || value === '') return true;
    try { const parsed: unknown = JSON.parse(value); return parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed); } catch { return false; }
};

function refused(operation: Operation, context: ExecutionContext, values: Parameters<typeof commandResult>[1]): CommandResult | QueryResult {
    return operation.kind === 'command' ? commandResult(context, values) : queryResult(context, values);
}

async function availabilityRefusal(operation: Operation, { availability, part }: { availability: AvailabilityService; part: Part },
    input: unknown, context: ExecutionContext): Promise<CommandResult | QueryResult | undefined> {
    try {
        const decision = await availability.decide(context, part, withoutCallerIdentity(input, operation.callerIdentities));
        if (decision.isAvailable) return undefined;
        return refused(operation, context, { isAuthorized: false, authorizationFailureReason: decision.reason });
    } catch (error) {
        if (!(error instanceof AvailabilityFailure)) throw error;
        const values = { exceptionMessages: ['The availability could not be decided. Try again.'], isRetryable: true };
        return refused(operation, context, values);
    }
}

function refusalFor(operation: Operation, service: () => AvailabilityService | undefined) {
    return async (input: unknown, context: ExecutionContext): Promise<CommandResult | QueryResult | undefined> => {
        const availability = service();
        const part = availability?.partOf(operation);
        if (!availability || !part) return undefined;
        // A query that reads the caller's identity refuses an unidentified caller before the availability gate answers.
        if (operation.kind !== 'command' && callerIdentityUnavailable(operation.callerIdentities, context))
            return queryResult(context, { isAuthorized: false });
        return availabilityRefusal(operation, { availability, part }, input, context);
    };
}

/** Decide availability first, before authorization, validation and the handler: a part that is not available is refused as such. */
function gated(operation: Operation, service: () => AvailabilityService | undefined): Operation {
    const refusal = refusalFor(operation, service);
    return { ...operation,
        async run(input, context, options) { return await refusal(input, context) ?? operation.run(input, context, options); },
        ...operation.validateCommand ? { async validateCommand(input: unknown, context: ExecutionContext) {
            return (await refusal(input, context) ?? await operation.validateCommand!(input, context)) as CommandResult;
        } } : {} };
}

type Definition = (NonNullable<ArcOptions['commands']> | NonNullable<ArcOptions['queries']> | NonNullable<ArcOptions['observableQueries']>)[number];

function resolveRoutePrefix(options: ArcOptions): string {
    const prefix = options.generatedApis?.routePrefix ?? 'api';
    if (prefix && !/^[a-zA-Z0-9_-]+(?:\/[a-zA-Z0-9_-]+)*$/.test(prefix)) throw new Error('Unsafe Arc prefix');
    return prefix;
}

function resolveSegmentsToSkip(options: ArcOptions): number {
    const skip = options.generatedApis?.segmentsToSkipForRoute ?? 0;
    if (!Number.isSafeInteger(skip) || skip < 0) throw new Error('Invalid namespace segments to skip');
    return skip;
}

function inspectClientOutput(item: Definition, options: ArcOptions): void {
    if (!item.clientOutput) return;
    const id = fullyQualifiedName(item);
    if (options.queries?.some(query => query === item) || options.observableQueries?.some(query => query === item))
        inspectClientQueryInput(item.schema, id);
    inspectClientInput(item.schema, id);
}

function assertObservableSchemesSupported(item: Definition, options: ArcOptions): void {
    if (options.observableQueries?.includes(item as NonNullable<ArcOptions['observableQueries']>[number]) &&
        authorizationRequirements(item.authorization).some(requirement => requirement.schemes?.length))
        throw new InvalidAuthorizationConfiguration(`Authentication schemes on observable query '${item.name}' require per-subscription authentication, which the hub does not support.`);
}

function assertUnambiguousArguments(item: Definition): void {
    if (!(item.schema instanceof z.ZodObject)) return;
    const folded = Object.keys(item.schema.shape).map(key => key.toLowerCase());
    if (new Set(folded).size !== folded.length) throw new Error(`Ambiguous Arc argument names: ${item.name}`);
}

function validateDefinitions(options: ArcOptions): void {
    for (const item of [...options.commands ?? [], ...options.queries ?? [], ...options.observableQueries ?? []]) {
        inspectClientOutput(item, options);
        validateAuthorization(item.authorization, item.name, options.authorizationPolicies ?? {}, options.authenticationSchemes ?? {});
        assertObservableSchemesSupported(item, options);
        assertCallerIdentity(item.name, item.callerIdentities,
            item.schema instanceof z.ZodObject ? Object.keys(item.schema.shape) : [], options.tenancy?.queryParameter ?? 'tenantId');
        assertUnambiguousArguments(item);
    }
}

function healthOperation(options: ArcOptions, observeHealth: (context: ExecutionContext) => ObservableSource<QueryHealthSnapshot>): Operation[] {
    if (!options.query?.enableObservableHealth) return [];
    return [{ ...observableOperation({
        name: 'ObserveHealth', namespace: 'QueryHealth', path: '/.cratis/queries/health',
        schema: z.object({}), authorization: { authenticated: true },
        observe: (_input, context) => observeHealth(context)
    }, '/.cratis/queries/health', options), internal: true }];
}

function availabilityOperation(options: ArcOptions, availability: AvailabilityHooks | undefined): Operation[] {
    if (!availability) return [];
    return [{ ...observableOperation({
        name: 'AvailableParts', namespace: 'Cratis.Arc.Availability', path: '/.cratis/availability',
        schema: z.object({ part: z.string().optional(), arguments: z.string().optional().refine(jsonObject, 'The arguments must be a JSON object') }),
        authorization: { anonymous: true },
        observe: (input, context) => availability.observe(context, { part: input.part || undefined,
            arguments: input.arguments ? JSON.parse(input.arguments) as unknown : undefined })
    }, '/.cratis/availability', options), internal: true }];
}

const discoveryPaths = ['/.cratis/commands', '/.cratis/queries', '/.cratis/authorization',
    '/.cratis/identity-details/schema', '/.cratis/users', '/.cratis/tenants', '/.cratis/context', '/openapi.json'];

function baseEndpoints(options: ArcOptions, discoveryAccess: DiscoveryAccess, availability: AvailabilityHooks | undefined): Map<string, string> {
    const endpoints = new Map<string, string>([
        ['/.cratis/commands', 'GET'], ['/.cratis/queries', 'GET'], ['/.cratis/authorization', 'GET'],
        ['/.cratis/identity-details/schema', 'GET'], ['/.cratis/users', 'GET'],
        ['/.cratis/tenants', 'GET'], ['/.cratis/context', 'GET'], ['/openapi.json', 'GET'],
        ['/.cratis/queries/ws', 'GET'], ['/.cratis/queries/sse', 'GET'],
        ['/.cratis/queries/sse/subscribe', 'POST'], ['/.cratis/queries/sse/unsubscribe', 'POST']
    ]);
    if (options.identityDetails) endpoints.set('/.cratis/me', 'GET');
    if (discoveryAccess.mapped) endpoints.set(RehearsalRoutes.rehearsals, 'GET');
    if (discoveryAccess.mapped && availability) endpoints.set(RehearsalRoutes.availabilityModel, 'GET');
    if (Switching.isOffered(options.switching)) endpoints.set(RehearsalRoutes.selectable, 'GET');
    return endpoints;
}

function withdrawEndpoints(endpoints: Map<string, string>, options: ArcOptions, discoveryAccess: DiscoveryAccess): void {
    if (!discoveryAccess.mapped) for (const path of discoveryPaths) endpoints.delete(path);
    if (options.introspection?.enabled === false) for (const path of ['/.cratis/commands', '/.cratis/queries', '/.cratis/authorization', '/openapi.json'])
        endpoints.delete(path);
}

function initialEndpoints(options: ArcOptions, discoveryAccess: DiscoveryAccess, availability: AvailabilityHooks | undefined): { endpoints: Map<string, string>; reserved: Set<string> } {
    const endpoints = baseEndpoints(options, discoveryAccess, availability);
    const reserved = new Set([...endpoints.keys(), '/.cratis/me', ...Object.values(RehearsalRoutes)]);
    withdrawEndpoints(endpoints, options, discoveryAccess);
    return { endpoints, reserved };
}

function isRouteTaken(path: string, routes: ReadonlyMap<string, Operation>, reserved: ReadonlySet<string>): boolean {
    return routes.has(path) || reserved.has(path);
}

function hasRouteConflict(operation: Operation, routes: ReadonlyMap<string, Operation>, reserved: ReadonlySet<string>): boolean {
    return isRouteTaken(operation.route, routes, reserved) ||
        (operation.kind === 'command' && isRouteTaken(operation.route + '/validate', routes, reserved));
}

function queryMethod(options: ArcOptions): string {
    return options.generatedApis?.enableQueryHttpMethod === false ? 'GET' : 'GET, QUERY';
}

function registerOperation(operation: Operation, options: ArcOptions, routes: Map<string, Operation>, endpoints: Map<string, string>): void {
    routes.set(operation.route, operation);
    endpoints.set(operation.route, operation.kind === 'command' ? 'POST' : queryMethod(options));
    if (operation.kind === 'command') {
        routes.set(operation.route + '/validate', operation);
        endpoints.set(operation.route + '/validate', 'POST');
    }
}

function registerOperations(operations: readonly Operation[], options: ArcOptions, routes: Map<string, Operation>,
    endpoints: Map<string, string>, reserved: ReadonlySet<string>): void {
    const names = new Set<string>();
    for (const operation of operations) {
        const name = `${operation.namespace ?? ''}.${operation.name}`.toLowerCase();
        if (names.has(name)) throw new Error(`Duplicate Arc operation: ${name}`);
        names.add(name);
        if (hasRouteConflict(operation, routes, reserved)) throw new Error(`Duplicate Arc route: ${operation.route}`);
        registerOperation(operation, options, routes, endpoints);
    }
}

export function createRouteTable(options: ArcOptions, discoveryAccess: DiscoveryAccess, observeHealth: (context: ExecutionContext) => ObservableSource<QueryHealthSnapshot>,
    availability?: AvailabilityHooks): {
    commands: readonly Operation[]; queries: readonly Operation[]; routes: ReadonlyMap<string, Operation>; endpoints: ReadonlyMap<string, string>
} {
    const prefix = resolveRoutePrefix(options);
    const skip = resolveSegmentsToSkip(options);
    validateDefinitions(options);
    const includeCommandName = options.generatedApis?.includeCommandNameInRoute;
    const includeQueryName = options.generatedApis?.includeQueryNameInRoute;
    const commandDefinitions = options.commands ?? [];
    const queryDefinitions = [...options.queries ?? [], ...options.observableQueries ?? []];
    const gate = (operation: Operation): Operation => availability ? gated(operation, availability.service) : operation;
    const commands = commandDefinitions.map(item => gate(commandOperation(item, routeFor(item, prefix, skip,
        includeRouteName(item, commandDefinitions, skip, includeCommandName)), options)));
    const queries = [
        ...(options.queries ?? []).map(item => gate(queryOperation(item, routeFor(item, prefix, skip,
            includeRouteName(item, queryDefinitions, skip, includeQueryName)), false, options))),
        ...(options.observableQueries ?? []).map(item => gate(observableOperation(item, routeFor(item, prefix, skip,
            includeRouteName(item, queryDefinitions, skip, includeQueryName)), options))),
        ...healthOperation(options, observeHealth),
        ...availabilityOperation(options, availability)
    ];
    const routes = new Map<string, Operation>();
    const { endpoints, reserved } = initialEndpoints(options, discoveryAccess, availability);
    registerOperations([...commands, ...queries], options, routes, endpoints, reserved);
    return { commands, queries, routes, endpoints };
}
