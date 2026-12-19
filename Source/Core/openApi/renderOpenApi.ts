// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import { SortDirection } from '../queries/SortDirection.js';
import type { Operation } from '../http/Operation.js';
import type { ArcOptions } from '../ArcOptions.js';
import { authorizationRequirements } from '../authorization/authorizationRequirements.js';
import { isObservableOperation } from '../queries/observable/ObservableOperation.js';
import { notReadySnapshotSchema, resultSchema } from './resultSchema.js';
import { isJwtBearer } from '../authentication/jwtBearer.js';

const pagingDescriptions: Record<string, string> = {
    page: 'Page number to show', pageSize: 'Number of items to limit a page to',
    sortBy: 'Sort by field name', sortDirection: 'Sort direction'
};

type Paths = Record<string, Record<string, unknown>>;
type Authorization = ReturnType<typeof authorizationRequirements>;
interface BearerSchemes { named: string[]; defaultBearer: string; schemes: string[] }

const jsonContent = (schema: unknown) => ({ 'application/json': { schema } });
const errorResponse = (description: string, operation: Operation) => ({ description, content: jsonContent(resultSchema(operation, false)) });

function bearerSchemes(options: ArcOptions): BearerSchemes {
    const named = Object.entries(options.authenticationSchemes ?? {}).filter(([, handler]) => isJwtBearer(handler)).map(([name]) => name);
    const defaultBearer = named.includes('bearer') ? 'arcBearer' : 'bearer';
    const schemes = [...named, ...(options.authentication?.some(isJwtBearer) ? [defaultBearer] : [])];
    return { named, defaultBearer, schemes };
}

function isProtectedRoute(requirements: Authorization): boolean {
    return requirements.some(requirement => !requirement.anonymous &&
        (requirement.authenticated || requirement.roles?.length || requirement.schemes?.length || requirement.policy));
}

function selectSecurity(options: ArcOptions, bearer: BearerSchemes, explicit: string[], protectedRoute: boolean): string[] {
    if (!protectedRoute || !bearer.schemes.length) return [];
    if (explicit.length) return explicit.filter(name => bearer.named.includes(name));
    return options.authentication?.some(isJwtBearer) ? [bearer.defaultBearer] : [];
}

interface ParameterSource { inputs: [string, unknown][]; reserved: Set<string>; paging: boolean }

function parameterSource(operation: Operation): ParameterSource {
    const inputs = Object.entries(operation.inputSchema.properties as Record<string, unknown> ?? {});
    const reserved = new Set(inputs.map(([name]) => name.toLowerCase()));
    const cardinality = operation.generatedReturn?.cardinality;
    // Advertise paging only for declared arrays and queryPage results; unknown returns cannot be inferred safely.
    const paging = cardinality === 'many' || cardinality === 'paged';
    return { inputs, reserved, paging };
}

function queryParameters(operation: Operation, observable: boolean, source: ParameterSource): unknown[] {
    const { inputs, reserved, paging } = source;
    return [
        ...inputs.map(([name, schema]) =>
            ({ name, in: 'query', required: (operation.inputSchema.required as string[] ?? []).includes(name), schema })),
        ...[
            ...(paging ? [
                ['page', { type: 'integer', format: 'int32', minimum: 0 }], ['pageSize', { type: 'integer', format: 'int32', minimum: 1 }],
                ['sortBy', { type: 'string' }],
                ['sortDirection', { type: 'string',
                    enum: [SortDirection.Ascending, 'ascending', SortDirection.Descending, 'descending'] }]
            ] as const : []),
            ...(observable ? [['waitForFirstResult', { type: 'boolean' }],
                ['waitForFirstResultTimeout', { type: 'number', exclusiveMinimum: 0, maximum: 120 }]] as const : [])
        ].filter(([name]) => !reserved.has(name.toLowerCase())).map(([name, schema]) => ({ name, in: 'query', required: false,
            ...(pagingDescriptions[name] ? { description: pagingDescriptions[name] } : {}), schema }))
    ];
}

function observableResponses(operation: Operation): Record<string, unknown> {
    return {
        '202': { description: 'No current value', content: jsonContent(notReadySnapshotSchema(operation)) },
        '408': errorResponse('First-result wait timed out', operation),
        '503': errorResponse('Subscription limit reached', operation)
    };
}

function successResponse(operation: Operation, observable: boolean): unknown {
    return { description: observable ? 'Snapshot or direct SSE stream' : 'Result', content: {
        ...jsonContent(resultSchema(operation)),
        ...(observable ? { 'text/event-stream': { schema: { type: 'string' } } } : {})
    } };
}

function operationResponses(operation: Operation, observable: boolean, response: unknown, unauthenticated: object): Record<string, unknown> {
    return { '200': response,
        ...(observable ? observableResponses(operation) : {}),
        '400': errorResponse('Invalid request', operation),
        ...unauthenticated,
        '403': errorResponse('Not authorized', operation),
        '500': errorResponse('Server error', operation) };
}

const validateDescriptions: Record<string, string> = {
    '200': 'Result', '400': 'Invalid request', '401': 'Unauthenticated', '403': 'Not authorized'
};

interface ValidateParts { operationId: string; tags: string[]; securityRequirements: object; requestBody: object; canAuthenticate: boolean }

function validateOperation(operation: Operation, parts: ValidateParts): unknown {
    const { operationId, tags, securityRequirements, requestBody, canAuthenticate } = parts;
    return {
        operationId: `${operationId}:validate`, tags,
        summary: `Validate ${operation.name} without executing it`,
        ...securityRequirements, requestBody,
        responses: Object.fromEntries(['200', '400', ...(canAuthenticate ? ['401'] : []), '403', '500'].map(code => [code, {
            description: validateDescriptions[code] ?? 'Server error',
            content: jsonContent(resultSchema(operation, false))
        }]))
    };
}

function renderOperation(paths: Paths, operation: Operation, options: ArcOptions, bearer: BearerSchemes): void {
    const observable = isObservableOperation(operation);
    const method = operation.kind === 'command' ? 'post' : 'get';
    const requirements = authorizationRequirements(operation.authorization);
    const explicit = [...new Set(requirements.flatMap(requirement => requirement.schemes ?? []))];
    const protectedRoute = isProtectedRoute(requirements);
    const security = selectSecurity(options, bearer, explicit, protectedRoute);
    const response = successResponse(operation, observable);
    const source = parameterSource(operation);
    const parameters = operation.kind === 'query' ? queryParameters(operation, observable, source) : undefined;
    const operationId = operation.fullyQualifiedName;
    paths[operation.route] ??= {};
    const tags = [operation.routeNamespace ?? operation.namespace ?? operation.name];
    const securityRequirements = security.length ? { security: security.map(name => ({ [name]: [] })) } : {};
    // Named handlers only run on routes that select them; default handlers run even on anonymous routes;
    // a host-supplied native principal can only produce 401 on protected routes.
    const canAuthenticate = !!(options.authentication?.length || explicit.length || (options.nativePrincipal && protectedRoute));
    const unauthenticated = canAuthenticate ? { '401': errorResponse('Unauthenticated', operation) } : {};
    const requestBody = { required: true, content: jsonContent(operation.inputSchema) };
    paths[operation.route]![method] = {
        operationId, tags,
        summary: operation.summary ?? '',
        ...securityRequirements,
        ...(operation.kind === 'command' ? { requestBody } : { parameters }),
        responses: operationResponses(operation, observable, response, unauthenticated)
    };
    if (operation.kind === 'command')
        (paths[operation.route + '/validate'] ??= {}).post = validateOperation(operation, { operationId, tags, securityRequirements, requestBody, canAuthenticate });
}

/** Render the GET representation of Arc routes. The QUERY method has no OpenAPI path-item equivalent. */
export function renderOpenApi(commands: readonly Operation[], queries: readonly Operation[], options: ArcOptions = {}): Record<string, unknown> {
    const paths: Paths = {};
    const bearer = bearerSchemes(options);
    for (const operation of [...commands, ...queries]) renderOperation(paths, operation, options, bearer);
    return { openapi: '3.1.0', info: { title: 'Arc', version: options.generatedApis?.openApiVersion ?? '0.1.0' },
        ...(bearer.schemes.length ? { components: { securitySchemes: Object.fromEntries(bearer.schemes.map(name => [name,
            { type: 'http', scheme: 'bearer' }])) } } : {}), paths };
}
