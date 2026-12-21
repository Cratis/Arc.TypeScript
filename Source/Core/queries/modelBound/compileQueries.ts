// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import { z } from 'zod';
import type { CompiledQuery } from './CompiledQuery.js';
import type { ServiceIdentifier } from '../../dependencyInjection/ServiceIdentifier.js';
import { reflectedParameters } from '../../reflection/reflectedParameters.js';
import { currentServices, type ServiceScope } from '../../dependencyInjection/ServiceScope.js';
import { isServiceInstance } from '../../dependencyInjection/ServiceRegistry.js';
import { ownMetadata } from '../../reflection/ownMetadata.js';
import { validateGeneratedReturn } from '../../reflection/validateGeneratedReturn.js';
import type { ClassType } from '../../reflection/ClassType.js';
import type { Parameter } from './Parameter.js';
import type { ParameterService } from './ParameterService.js';
import type { ParameterArgument } from './ParameterArgument.js';
import type { ArtifactMetadata } from '../../reflection/ArtifactMetadata.js';
import type { Authorization } from '../../authorization/Authorization.js';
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

type QueryMethod = (...parameters: unknown[]) => unknown;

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

function methodParameterNames(type: ClassType, name: string, method: QueryMethod): readonly string[] | undefined {
    const member = Object.getOwnPropertyDescriptor(type, name);
    // An arrow's source does not distinguish a class field from an arrow installed as a method.
    // Public static fields are enumerable; only a non-enumerable method slot may use an arrow.
    return member && member.value === method ? readParameterNames(method, !member.enumerable) : undefined;
}

/** Verify the method parameter for each positional caller-identity binding (`caller_id` and `callerId` are equivalent). */
function assertCallerIdentityPositions(type: ClassType, name: string, parameters: readonly Parameter[],
    method: QueryMethod): void {
    if (!parameters.some(parameter => parameter.kind === 'callerIdentity')) return;
    const read = methodParameterNames(type, name, method);
    // A repeated name (or two spellings of one) binds the last position at runtime, so no position can be verified.
    const names = read && new Set(read.map(canonicalKey)).size === read.length ? read : undefined;
    parameters.forEach((parameter, index) => {
        if (parameter.kind !== 'callerIdentity') return;
        const actualName = names?.[index];
        if (actualName === undefined)
            throw new Error(`Invalid caller identity parameter ${type.name}.${name}.${parameter.name}: cannot verify the method parameter at position ${index + 1}`);
        if (canonicalKey(actualName) === canonicalKey(parameter.name)) return;
        throw new Error(`Invalid caller identity parameter ${type.name}.${name}.${parameter.name}: it is declared at position ${index + 1}, where the method has parameter '${actualName}'`);
    });
}

function assertParameterDeclarations(type: ClassType, name: string, parameters: readonly Parameter[]): void {
    for (const parameter of parameters) if (!['argument', 'service', 'options', 'callerIdentity'].includes((parameter as { kind?: string }).kind ?? ''))
        throw new Error(`Unsupported query parameter declaration on ${type.name}.${name}`);
    // Only the exact marker form is accepted: any extra option (optional, nullable, ...) fails registration, never open.
    for (const parameter of parameters) if (parameter.kind === 'callerIdentity' &&
        Object.keys(parameter).some(key => !['kind', 'name', 'part'].includes(key)))
        throw new Error(`Invalid caller identity parameter ${type.name}.${name}.${String(parameter.name)}: unsupported option`);
}

function declaredParameters(type: ClassType, name: string, declaration: QueryMetadata, method: QueryMethod): readonly Parameter[] {
    if (declaration.parameters || !method.length) return declaration.parameters ?? [];
    return reflectedParameters(type, name, method.length).map(token => ({ kind: 'service', token }));
}

function isBound(method: QueryMethod, parameters: readonly Parameter[], declaration: QueryMetadata): boolean {
    if (method.length === parameters.length) return true;
    return declaration.generated === true && method.length < parameters.length;
}

function matchesArgumentsModel(argumentsModel: WireType, parameters: readonly Parameter[]): boolean {
    const declared = fieldsFor(argumentsModel);
    const arguments_ = argumentsOnly(parameters);
    if (declared.length !== arguments_.length) return false;
    return declared.every(field => arguments_.some(parameter => parameter.name === field.name && parameter.type === field.type));
}

function parametersFor(type: ClassType, name: string, declaration: QueryMetadata, method: QueryMethod): readonly Parameter[] {
    const parameters = declaredParameters(type, name, declaration, method);
    assertParameterDeclarations(type, name, parameters);
    assertStringSlots(type, name, parameters);
    assertCallerIdentityPositions(type, name, parameters, method);
    if (!isBound(method, parameters, declaration)) throw new Error(`Unbound parameters on ${type.name}.${name}`);
    if (declaration.argumentsModel && !matchesArgumentsModel(declaration.argumentsModel as WireType, parameters))
        throw new Error(`Query arguments model does not match ${type.name}.${name}`);
    return parameters;
}

function inputFor(type: ClassType, name: string, parameters: readonly Parameter[], tenantParameter?: string): {
    shape: Record<string, z.ZodType>; services: ServiceIdentifier<unknown>[]; callerIdentities: CallerIdentityBinding[]
} {
    const names = new Set<string>();
    const shape: Record<string, z.ZodType> = {};
    const services: ServiceIdentifier<unknown>[] = [];
    const callerIdentities: CallerIdentityBinding[] = [];
    const addArgument = (parameter: ParameterArgument) => {
        const folded = parameter.name.toLowerCase();
        if (names.has(folded)) throw new Error(`Ambiguous query argument: ${type.name}.${name}.${parameter.name}`);
        names.add(folded);
        shape[parameter.name] = schemaFor(parameter.type, { optional: parameter.optional }, parameter.element);
    };
    // One traversal in declaration order: services and arguments are read interleaved.
    for (const parameter of parameters) {
        if (parameter.kind === 'service' && !parameter.optional) services.push(parameter.token);
        else if (parameter.kind === 'argument') addArgument(parameter);
        else if (parameter.kind === 'callerIdentity') callerIdentities.push({ name: parameter.name, part: parameter.part });
    }
    assertCallerIdentity(`${type.name}.${name}`, callerIdentities, Object.keys(shape), tenantParameter);
    return { shape, services, callerIdentities };
}

type ValidationContext = { signal: AbortSignal; correlationId: string };
type CompiledInput = { parameters: readonly Parameter[]; declaration: QueryMetadata; graph: ModelGraphValidator };

async function validateInput({ parameters, declaration, graph }: CompiledInput, input: unknown, context: ValidationContext) {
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

function contradictsGeneratedReturn(declaration: QueryMetadata): boolean {
    const generatedObservable = declaration.result?.observable;
    return generatedObservable !== undefined && generatedObservable !== declaration.observable;
}

const isObservablePage = (declaration: QueryMetadata): boolean =>
    declaration.result?.cardinality === 'paged' && declaration.observable;

function throwIfInvalidReturn(type: ClassType, name: string, declaration: QueryMetadata) {
    if (contradictsGeneratedReturn(declaration))
        throw new Error(`Query ${type.name}.${name} observable declaration does not match its generated return metadata`);
    if (isObservablePage(declaration)) throw new Error(`Query ${type.name}.${name} cannot return an observable page`);
}

const requiresIdentity = (authorization: Authorization): boolean =>
    Boolean(authorization.authenticated || authorization.roles?.length);

function authorizationFor(type: ClassType, name: string, metadata: ArtifactMetadata): Authorization | undefined {
    const authorization = metadata.methodAuthorization?.get(name) ?? metadata.authorization;
    if (authorization?.anonymous && requiresIdentity(authorization))
        throw new Error(`Conflicting Arc authorization: ${type.name}.${name}`);
    return authorization;
}

const resolvesService = (parameter: Parameter, scope: ServiceScope): parameter is ParameterService =>
    parameter.kind === 'service' && !(parameter.optional && !scope.registry.hasRegistration(parameter.token));

function suppliedValue(parameter: Exclude<Parameter, { kind: 'callerIdentity' }>, values: Record<string, unknown>, options: QueryOptions): unknown {
    if (parameter.kind === 'service') return null;
    if (parameter.kind === 'options') return options;
    return decode(parameter.type, values[parameter.name], parameter.element);
}

function isStream(value: unknown): value is object {
    if (!value || typeof value !== 'object') return false;
    if (typeof (value as AsyncIterable<unknown>)[Symbol.asyncIterator] === 'function') return true;
    return 'subscribe' in value && typeof value.subscribe === 'function';
}

const cleanupFailure = (rejection: SnapshotStreamError, error: unknown) =>
    new AggregateError([rejection, error], `${rejection.message}; stream cleanup failed: ${String(error)}`, { cause: error });

type QueryTarget = { type: ClassType; name: string; method: QueryMethod; parameters: readonly Parameter[] };

function performerFor({ type, method, parameters }: QueryTarget) {
    return async (input: unknown, context: ExecutionContext, options: QueryOptions): Promise<unknown> => {
        const values = input as Record<string, unknown>;
        const scope = currentServices();
        const arguments_ = await Promise.all(parameters.map(async parameter => {
            if (parameter.kind === 'callerIdentity') return requireCallerIdentity(parameter, context);
            const value = resolvesService(parameter, scope) ? await scope.resolve(parameter.token) : suppliedValue(parameter, values, options);
            throwIfCanceled(context, 'Query canceled');
            return value;
        }));
        throwIfCanceled(context, 'Query canceled');
        return method.apply(type, arguments_);
    };
}

function snapshotPerformerFor(target: QueryTarget, declaration: QueryMetadata) {
    const perform = performerFor(target);
    return async (input: unknown, context: ExecutionContext, options: QueryOptions): Promise<unknown> => {
        const value = await perform(input, context, options);
        if (isStream(value)) {
            // Await cleanup and throw here; an extra async hop would delay the rejection callers observe.
            const rejection = new SnapshotStreamError(`Snapshot query ${target.type.name}.${target.name} returned an observable`, value);
            try { if (!isServiceInstance(currentServices().registry, value)) await releaseSnapshotStream(value); }
            catch (error) { throw cleanupFailure(rejection, error); }
            throw rejection;
        }
        validateGeneratedReturn(`${target.type.name}.${target.name}`, declaration.result, value);
        return value;
    };
}

function methodFor(type: ClassType, name: string): QueryMethod {
    const method: unknown = Reflect.get(type, name);
    if (typeof method !== 'function') throw new Error(`Query ${type.name}.${name} requires a static method`);
    return method as QueryMethod;
}

function compileQuery(type: ClassType, namespace: string, [name, declaration]: readonly [string, QueryMetadata],
    graph?: ModelGraphValidator, tenantParameter?: string): CompiledQuery {
    const metadata = ownMetadata(type);
    const method = methodFor(type, name);
    const parameters = parametersFor(type, name, declaration, method);
    throwIfInvalidReturn(type, name, declaration);
    const { shape, services, callerIdentities } = inputFor(type, name, parameters, tenantParameter);
    const authorization = authorizationFor(type, name, metadata);
    const target = { type, name, method, parameters };
    const routeNamespace = metadata.namespace ?? namespace;
    const descriptor = {
        name, namespace: [routeNamespace, type.name].filter(Boolean).join('.'), routeNamespace,
        path: metadata.methodRoutes?.get(name) ?? metadata.path,
        summary: metadata.methodSummaries?.get(name), generatedReturn: declaration.result,
        authorization, availability: metadata.availability, callerIdentities: callerIdentities.length ? callerIdentities : undefined,
        schema: z.object(shape), wireOutput: true, wireType: type,
        wireInputSchema: z.toJSONSchema(z.object(shape), { io: 'input' }), handlerDependencies: services,
        validate: graph ? (input: unknown, context: ValidationContext) =>
            validateInput({ parameters, declaration, graph }, input, context) : undefined
    };
    if (declaration.observable) {
        const perform = performerFor(target);
        return {
            definition: { ...descriptor, observe: async (input, context, options) =>
                await perform(input, context, options) as ObservableSource<unknown> },
            dependencies: services, observable: true
        };
    }
    return { definition: { ...descriptor, perform: snapshotPerformerFor(target, declaration) }, dependencies: services, observable: false };
}

/** Compile static read-model queries onto Arc's query pipelines. */
export function compileQueries(type: ClassType, namespace: string, graph?: ModelGraphValidator,
    tenantParameter?: string): CompiledQuery[] {
    const metadata = ownMetadata(type);
    if (!metadata.readModel) throw new Error(`Not an Arc read model: ${type.name}`);
    return [...metadata.queryMethods ?? []].map(entry => compileQuery(type, namespace, entry, graph, tenantParameter));
}
