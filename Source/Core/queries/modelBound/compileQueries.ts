// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import { z } from 'zod';
import type { CompiledQuery } from './CompiledQuery.js';
import type { ServiceIdentifier } from '../../dependencyInjection/ServiceIdentifier.js';
import { reflectedParameters } from '../../reflection/reflectedParameters.js';
import { currentServices } from '../../dependencyInjection/ServiceScope.js';
import { isServiceInstance } from '../../dependencyInjection/ServiceRegistry.js';
import { ownMetadata } from '../../reflection/ownMetadata.js';
import { validateGeneratedReturn } from '../../reflection/validateGeneratedReturn.js';
import type { ClassType } from '../../reflection/ClassType.js';
import type { Parameter } from './Parameter.js';
import type { WireType } from '../../reflection/WireType.js';
import type { QueryMetadata } from './QueryMetadata.js';
import type { QueryOptions } from '../QueryOptions.js';
import type { ObservableSource } from '../observable/ObservableSource.js';
import { decode, fieldsFor, schemaFor } from '../../reflection/wireSchema.js';
import type { ModelGraphValidator } from '../../validation/ModelGraphValidator.js';
import type { ExecutionContext } from '../../execution/ExecutionContext.js';
import { throwIfCanceled } from '../../execution/throwIfCanceled.js';
import { assertCallerIdentity, canonicalKey, requireCallerIdentity } from '../callerIdentity.js';
import type { CallerIdentityBinding } from '../CallerIdentityBinding.js';
import { readParameterNames } from './readParameterNames.js';
import { releaseSnapshotStream, SnapshotStreamError } from './snapshotStreamSource.js';

const argumentsOnly = (parameters: readonly Parameter[]): Extract<Parameter, { kind: 'argument' }>[] =>
    parameters.filter((parameter): parameter is Extract<Parameter, { kind: 'argument' }> => parameter.kind === 'argument');

/** Emitted (legacy decorator) metadata, when present, must show a string in every caller-identity slot. */
function assertStringSlots(type: ClassType, name: string, parameters: readonly Parameter[]): void {
    const reflection = Reflect as typeof Reflect & { getMetadata?: (key: string, target: object, member: string) => unknown };
    const emitted = reflection.getMetadata?.('design:paramtypes', type, name);
    if (!Array.isArray(emitted)) return;
    parameters.forEach((parameter, index) => {
        if (parameter.kind === 'callerIdentity' && emitted[index] !== String)
            throw new Error(`Invalid caller identity parameter ${type.name}.${name}.${parameter.name}: the parameter must be a string`);
    });
}

/**
 * The value is injected by position, so the function's own parameter at a caller-identity slot must carry the declared name (spelled alike on the wire: `caller_id` and `callerId` are one name);
 * a reordered declaration would otherwise hand the claim to one parameter and the client's value to another. Names that cannot
 * be read from the source (destructuring, rest, native or bound functions) are not compared: position is authoritative.
 */
function assertCallerIdentityPositions(type: ClassType, name: string, parameters: readonly Parameter[],
    method: (...parameters: unknown[]) => unknown): void {
    if (!parameters.some(parameter => parameter.kind === 'callerIdentity')) return;
    const names = readParameterNames(method);
    if (!names) return;
    parameters.forEach((parameter, index) => {
        if (parameter.kind === 'callerIdentity' && index < names.length && canonicalKey(names[index]!) !== canonicalKey(parameter.name))
            throw new Error(`Invalid caller identity parameter ${type.name}.${name}.${parameter.name}: it is declared at position ${index + 1}, where the method has parameter '${names[index]}'`);
    });
}

function parametersFor(type: ClassType, name: string, declaration: QueryMetadata,
    method: (...parameters: unknown[]) => unknown): readonly Parameter[] {
    let parameters: readonly Parameter[] = declaration.parameters ?? [];
    if (!declaration.parameters && method.length) {
        parameters = reflectedParameters(type, name, method.length).map(token => ({ kind: 'service', token }));
    }
    for (const parameter of parameters) if (!['argument', 'service', 'options', 'callerIdentity'].includes((parameter as { kind?: string }).kind ?? ''))
        throw new Error(`Unsupported query parameter declaration on ${type.name}.${name}`);
    // Only the exact marker form is accepted: any extra option (optional, nullable, ...) fails registration, never open.
    for (const parameter of parameters) if (parameter.kind === 'callerIdentity' &&
        Object.keys(parameter).some(key => !['kind', 'name', 'part'].includes(key)))
        throw new Error(`Invalid caller identity parameter ${type.name}.${name}.${String(parameter.name)}: unsupported option`);
    assertStringSlots(type, name, parameters);
    if (!declaration.generated) assertCallerIdentityPositions(type, name, parameters, method);
    if (method.length !== parameters.length && !(declaration.generated && method.length < parameters.length))
        throw new Error(`Unbound parameters on ${type.name}.${name}`);
    if (declaration.argumentsModel) {
        const declared = fieldsFor(declaration.argumentsModel as WireType);
        const arguments_ = argumentsOnly(parameters);
        if (declared.length !== arguments_.length || declared.some(field =>
            !arguments_.some(parameter => parameter.name === field.name && parameter.type === field.type)))
            throw new Error(`Query arguments model does not match ${type.name}.${name}`);
    }
    return parameters;
}

function inputFor(type: ClassType, name: string, parameters: readonly Parameter[], tenantParameter?: string): {
    shape: Record<string, z.ZodType>; services: ServiceIdentifier<unknown>[]; callerIdentities: CallerIdentityBinding[]
} {
    const names = new Set<string>();
    const shape: Record<string, z.ZodType> = {};
    const services: ServiceIdentifier<unknown>[] = [];
    for (const parameter of parameters) {
        if (parameter.kind === 'service' && !parameter.optional) services.push(parameter.token);
        else if (parameter.kind === 'argument') {
            const folded = parameter.name.toLowerCase();
            if (names.has(folded)) throw new Error(`Ambiguous query argument: ${type.name}.${name}.${parameter.name}`);
            names.add(folded);
            shape[parameter.name] = schemaFor(parameter.type, { optional: parameter.optional }, parameter.element);
        }
    }
    const callerIdentities: CallerIdentityBinding[] = parameters.flatMap(parameter =>
        parameter.kind === 'callerIdentity' ? [{ name: parameter.name, part: parameter.part }] : []);
    assertCallerIdentity(`${type.name}.${name}`, callerIdentities, Object.keys(shape), tenantParameter);
    return { shape, services, callerIdentities };
}

async function validateInput(parameters: readonly Parameter[], declaration: QueryMetadata, graph: ModelGraphValidator,
    input: unknown, context: { signal: AbortSignal; correlationId: string }) {
    const values = input as Record<string, unknown>;
    const arguments_ = argumentsOnly(parameters);
    const decoded = Object.fromEntries(arguments_.map(parameter => [parameter.name,
        decode(parameter.type, values[parameter.name], parameter.element)]));
    if (declaration.argumentsModel) {
        const model = Object.assign(Reflect.construct(declaration.argumentsModel, []), decoded);
        return graph.validate(model, context.signal, '', context.correlationId);
    }
    const results = [];
    for (const parameter of arguments_) {
        const value = decoded[parameter.name];
        if (value != null) results.push(...await graph.validate(value, context.signal, parameter.name, context.correlationId));
    }
    return results;
}

function compileQuery(type: ClassType, namespace: string, name: string, declaration: QueryMetadata,
    graph?: ModelGraphValidator, tenantParameter?: string): CompiledQuery {
    const metadata = ownMetadata(type);
    const method: unknown = Reflect.get(type, name);
    if (typeof method !== 'function') throw new Error(`Query ${type.name}.${name} requires a static method`);
    const parameters = parametersFor(type, name, declaration, method as (...parameters: unknown[]) => unknown);
    if (declaration.result && declaration.result.observable !== undefined && declaration.result.observable !== declaration.observable)
        throw new Error(`Query ${type.name}.${name} observable declaration does not match its generated return metadata`);
    if (declaration.result?.cardinality === 'paged' && declaration.observable)
        throw new Error(`Query ${type.name}.${name} cannot return an observable page`);
    const { shape, services, callerIdentities } = inputFor(type, name, parameters, tenantParameter);
    const methodAuthorization = metadata.methodAuthorization?.get(name);
    const authorization = methodAuthorization ?? metadata.authorization;
    if (authorization?.anonymous && (authorization.authenticated || authorization.roles?.length))
        throw new Error(`Conflicting Arc authorization: ${type.name}.${name}`);
    const perform = async (input: unknown, context: ExecutionContext, options: QueryOptions): Promise<unknown> => {
        const values = input as Record<string, unknown>;
        const scope = currentServices();
        const arguments_ = await Promise.all(parameters.map(async parameter => {
            if (parameter.kind === 'callerIdentity') return requireCallerIdentity(parameter, context);
            const value = parameter.kind === 'service' ?
                parameter.optional && !scope.registry.hasRegistration(parameter.token) ? null : await scope.resolve(parameter.token) :
                parameter.kind === 'options' ? options : decode(parameter.type, values[parameter.name], parameter.element);
            throwIfCanceled(context, 'Query canceled');
            return value;
        }));
        throwIfCanceled(context, 'Query canceled');
        return method.apply(type, arguments_);
    };
    const descriptor = {
        name, namespace: [metadata.namespace ?? namespace, type.name].filter(Boolean).join('.'),
        routeNamespace: metadata.namespace ?? namespace,
        path: metadata.methodRoutes?.get(name) ?? metadata.path,
        summary: metadata.methodSummaries?.get(name), generatedReturn: declaration.result,
        authorization, availability: metadata.availability, callerIdentities: callerIdentities.length ? callerIdentities : undefined, schema: z.object(shape), wireOutput: true, wireType: type,
        wireInputSchema: z.toJSONSchema(z.object(shape), { io: 'input' }), handlerDependencies: services,
        validate: graph ? (input: unknown, context: { signal: AbortSignal; correlationId: string }) =>
            validateInput(parameters, declaration, graph, input, context) : undefined
    };
    if (declaration.observable) return {
        definition: { ...descriptor, observe: async (input, context, options) =>
            await perform(input, context, options) as ObservableSource<unknown> },
        dependencies: services, observable: true
    };
    return {
        definition: { ...descriptor, perform: async (input, context, options) => {
            const value = await perform(input, context, options);
            if (value && typeof value === 'object' &&
                (typeof (value as AsyncIterable<unknown>)[Symbol.asyncIterator] === 'function' ||
                    'subscribe' in value && typeof value.subscribe === 'function')) {
                const rejection = new SnapshotStreamError(`Snapshot query ${type.name}.${name} returned an observable`, value);
                try { if (!isServiceInstance(currentServices().registry, value)) await releaseSnapshotStream(value); }
                catch (error) {
                    throw new AggregateError([rejection, error], `${rejection.message}; stream cleanup failed: ${String(error)}`, { cause: error });
                }
                throw rejection;
            }
            validateGeneratedReturn(`${type.name}.${name}`, declaration.result, value);
            return value;
        } },
        dependencies: services, observable: false
    };
}

/** Compile static read-model queries onto Arc's query pipelines. */
export function compileQueries(type: ClassType, namespace: string, graph?: ModelGraphValidator,
    tenantParameter?: string): CompiledQuery[] {
    const metadata = ownMetadata(type);
    if (!metadata.readModel) throw new Error(`Not an Arc read model: ${type.name}`);
    return [...metadata.queryMethods ?? []].map(([name, declaration]) => compileQuery(type, namespace, name, declaration, graph, tenantParameter));
}
