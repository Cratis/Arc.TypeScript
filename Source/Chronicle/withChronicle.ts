// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import { ArcApplicationBuilder, readModelCollectionNameResolver, serviceToken, Severity } from '@cratis/arc.core';
import { EventStoreNamespaceName } from '@cratis/chronicle';
import type { ArcServer, ReadModelInterceptor } from '@cratis/arc.core';
import { ArcApplicationBuilder as FetchArcApplicationBuilder } from '@cratis/arc.core/fetch';
import type { Constructor } from '@cratis/fundamentals';
import { eventRoutingFor } from './eventRouting.js';
import { eventSourceReferenceFor, resolveEventSourceSelector } from './eventSourceDefinition.js';
import { validateEventSourceReference } from './eventSourceRoute.js';
import { ChronicleArtifacts } from './ChronicleArtifacts.js';
import { ChronicleReadModels } from './ChronicleReadModels.js';
import { ChronicleReadModelInterceptor } from './ChronicleReadModelInterceptor.js';
import { ChronicleReadModelForCommandResolver } from './ChronicleReadModelForCommandResolver.js';
import { ChronicleResponseHandler } from './ChronicleResponseHandler.js';
import { ChronicleCommandKeyResolver } from './ChronicleCommandKeyResolver.js';
import { ChronicleRuntime } from './ChronicleRuntime.js';
import { ChronicleScopedStore } from './ChronicleStores.js';
import type { ChronicleRegistration } from './ChronicleOptions.js';
import { runChronicleCommand } from './runChronicleCommand.js';
import { ChronicleCommandScope } from './ChronicleCommandScope.js';
import { hasProtectedReadModel } from './hasProtectedReadModel.js';
import { chronicleArtifactActivator, chronicleArtifactActivatorEventStore } from './chronicleArtifactActivator.js';
import { auditEventTypes } from './auditing/AuditEvents.js';
import { ChronicleAudit } from './auditing/ChronicleAudit.js';
import { ChronicleBranches } from './rehearsals/ChronicleBranches.js';

/** Resolve the Chronicle runtime singleton outside a request. */
async function resolveRuntime(server: ArcServer): Promise<ChronicleRuntime> {
    const scope = server.services.createScope(Object.freeze({ correlationId: crypto.randomUUID(), principal: undefined, tenantId: undefined,
        signal: new AbortController().signal, allowedSeverity: Severity.Warning }));
    try { return await server.runInScope(scope, () => scope.resolve(ChronicleRuntime)); }
    finally { await scope.dispose(); }
}

/** What the registration callbacks share: the built server and its lazily resolved runtime. */
interface ChronicleState {
    server: ArcServer | undefined;
    runtime: Promise<ChronicleRuntime> | undefined;
}

const runtimeOf = (state: ChronicleState, built: ArcServer): Promise<ChronicleRuntime> => state.runtime ??= resolveRuntime(built);

type ResolvedRegistration = ReturnType<typeof resolveRegistration>;

function mergeRegistration(builder: ArcApplicationBuilder, options: Partial<ChronicleRegistration>) {
    const configured = { ...builder.configuration.Cratis?.Chronicle };
    if (options.client || options.connectionString) delete configured.connectionString;
    return { ...configured, ...options };
}

const lacksConnection = (registration: { connectionString?: string; client?: unknown }) => !registration.connectionString && !registration.client;
const hasBothConnections = (registration: { connectionString?: string; client?: unknown }) => registration.connectionString && registration.client;

const isInvalidRegistration = (registration: ReturnType<typeof mergeRegistration>) =>
    !registration.eventStore || lacksConnection(registration) || hasBothConnections(registration);

function resolveRegistration(builder: ArcApplicationBuilder, options: Partial<ChronicleRegistration>) {
    const registration = mergeRegistration(builder, options);
    if (isInvalidRegistration(registration)) throw new Error('Chronicle requires eventStore and exactly one of connectionString or client');
    // Arc never changes a caller-owned client, so a policy passed here could not take effect.
    if (registration.client && registration.readModelNamingPolicy)
        throw new Error('Chronicle readModelNamingPolicy applies only to an Arc-owned client; set it in the ChronicleOptions the caller-owned client is created with');
    return registration;
}

function addRehearsalObserver(builder: ArcApplicationBuilder, state: ChronicleState): void {
    builder.addBuiltObserver(built => {
        state.server = built;
        // Register the declared rehearsals in the default namespace and open their event stores, in the background, so a
        // Chronicle that is not reachable yet does not hold the application back. Other namespaces register on first use.
        const rehearsals = built.switching.rehearsals.all;
        if (rehearsals.length) void runtimeOf(state, built).then(chronicle => chronicle.rehearsals.registerAll(EventStoreNamespaceName.default.value, rehearsals))
            .catch(async (error: unknown) => {
                try { await built.options.logger?.(new Error('Could not register the rehearsals with Chronicle', { cause: error }), ''); }
                catch { /* Registration is retried on first use. */ }
            });
    });
}

function addAuditDecorator(builder: ArcApplicationBuilder, state: ChronicleState): void {
    // The audit trail is also appended to the event log of the tenant's production namespace.
    builder.addAuditDecorator(inner => new ChronicleAudit(inner, async tenant => {
        if (!state.server) throw new Error('Arc must be built before the audit trail can be appended to Chronicle');
        return (await runtimeOf(state, state.server)).getProductionStore(tenant);
    }));
}

type CallerActivator = ResolvedRegistration['client'] extends infer C ? C extends { options?: { artifactActivator?: infer A } } ? A : never : never;

function mismatchedCallerActivator(registration: ResolvedRegistration, callerActivator: CallerActivator | undefined): boolean {
    return !!(registration.activateArtifactsInScopes && registration.client &&
        chronicleArtifactActivatorEventStore(callerActivator) !== registration.eventStore);
}

function resolveActivator(registration: ResolvedRegistration, state: ChronicleState) {
    // A caller-owned client is never changed: its creator installs the activator, and Arc only checks that it did.
    const callerActivator = registration.client?.options?.artifactActivator;
    if (mismatchedCallerActivator(registration, callerActivator))
        throw new Error(`Chronicle activateArtifactsInScopes with a caller-owned client requires creating it with artifactActivator: chronicleArtifactActivator(server, '${
            registration.eventStore}'). Also pass reactorResultHandler: reactorCommandResultHandler(server, '${registration.eventStore}') so returned commands run through Arc`);
    return selectActivator(registration, callerActivator, state);
}

function selectActivator(registration: ResolvedRegistration, callerActivator: CallerActivator | undefined, state: ChronicleState) {
    return !registration.activateArtifactsInScopes ? undefined : registration.client ? callerActivator : chronicleArtifactActivator(() => {
        if (!state.server) throw new Error('Arc must be built before Chronicle artifacts can be activated');
        return state.server;
    }, registration.eventStore!);
}

function addActivationObserver(builder: ArcApplicationBuilder, artifacts: ChronicleArtifacts): void {
    // Arc constructs activated artifacts, so their registrations must be resolvable when the application is built.
    builder.addBuiltObserver(built => {
        for (const artifact of [...artifacts.reactors, ...artifacts.reducers]) {
            const error = builder.services.deferredFallbackError(artifact);
            if (error !== undefined) throw new Error(`Chronicle artifact ${artifact.name} cannot be activated in a scope: ${
                error instanceof Error ? error.message : String(error)}`, { cause: error });
        }
        built.services.preflight([...artifacts.reactors, ...artifacts.reducers]);
    });
}

function addEventSourceValidation(builder: ArcApplicationBuilder, registration: ResolvedRegistration,
    artifacts: ChronicleArtifacts, routedTypes: Set<Constructor>): void {
    // Fail at startup, not on the first append, when a command's event source definition cannot work. Referencing a
    // definition class makes it a registered artifact, so discovery needs no separate step and no import cycle.
    builder.addBuiltObserver(() => {
        for (const type of routedTypes) {
            const reference = eventSourceReferenceFor(type)!;
            const selector = resolveEventSourceSelector(reference.source);
            if (!registration.client && typeof selector !== 'string') artifacts.register(selector);
            validateEventSourceReference(`Command ${type.name}`, reference, eventRoutingFor(type),
                registration.client ? undefined : artifacts.eventSources);
        }
    });
}

function addProtectedReadModelInterceptor(builder: ArcApplicationBuilder, model: Constructor, registeredInterceptors: Set<Constructor>): void {
    if (registeredInterceptors.has(model) || !hasProtectedReadModel(model)) return;
    registeredInterceptors.add(model);
    const token = serviceToken<ReadModelInterceptor>(`Chronicle read model release: ${model.name}`);
    builder.services.addScoped(token, async scope =>
        new ChronicleReadModelInterceptor(model as Constructor<object>, await scope.resolve(ChronicleScopedStore), scope.identity!));
    builder.addReadModelInterceptor(token);
}

function addArtifactObserver(builder: ArcApplicationBuilder, artifacts: ChronicleArtifacts, routedTypes: Set<Constructor>,
    activator: unknown): void {
    const registeredInterceptors = new Set<Constructor>();
    builder.addArtifactObserver(type => {
        const matched = artifacts.register(type as Constructor);
        if (eventSourceReferenceFor(type)) routedTypes.add(type as Constructor);
        // Deferred scoped fallbacks: explicit, options.services and decorated lifetimes win at build time.
        for (const artifact of [...artifacts.reactors, ...artifacts.reducers]) builder.services.addScopedFallback(artifact);
        for (const model of artifacts.readModels) addProtectedReadModelInterceptor(builder, model, registeredInterceptors);
        return matched;
    // Only scoped activation also claims Chronicle-only classes discovered before withChronicle; without it, behavior is unchanged.
    }, activator !== undefined);
}

interface RuntimeDependencies {
    registration: ResolvedRegistration;
    artifacts: ChronicleArtifacts;
    state: ChronicleState;
    activator: ReturnType<typeof resolveActivator>;
}

function addRuntimeService(builder: ArcApplicationBuilder, { registration, artifacts, state, activator }: RuntimeDependencies): void {
    builder.services.addSingleton(ChronicleRuntime, async scope => {
        // withMongoDB may register the collection rule before or after this call; checking here, once Arc is built, sees both.
        // optionalService only binds command and query parameters, and scope.resolve rejects it, so look the registration up.
        const hasCollectionRule = builder.services.registrations.some(registered => registered.token === readModelCollectionNameResolver);
        const collectionName = registration.client || registration.readModelNamingPolicy || !hasCollectionRule ? undefined :
            await scope.resolve(readModelCollectionNameResolver);
        return new ChronicleRuntime(registration as ChronicleRegistration, artifacts, () => {
            if (!state.server) throw new Error('Arc must be built before Chronicle reactor commands can run');
            return state.server;
        }, registration.client ? undefined : activator, collectionName);
    });
}

function addScopedServices(builder: ArcApplicationBuilder, artifacts: ChronicleArtifacts): void {
    builder.services.addScoped(ChronicleScopedStore, async scope => new ChronicleScopedStore(await scope.resolve(ChronicleRuntime), scope));
    builder.services.addScoped(ChronicleBranches, async scope => {
        const [store, runtime] = [await scope.resolve(ChronicleScopedStore), await scope.resolve(ChronicleRuntime)];
        return new ChronicleBranches({ getStore: context => store.getStore(context), getStoreIn: namespace => runtime.getStoreIn(namespace) },
            scope.identity!);
    });
    builder.services.addScoped(ChronicleReadModels, async scope =>
        new ChronicleReadModels(await scope.resolve(ChronicleScopedStore), scope.identity!));
    builder.services.addScoped(ChronicleReadModelForCommandResolver, async scope =>
        new ChronicleReadModelForCommandResolver(await scope.resolve(ChronicleScopedStore), artifacts));
}

/** Register Chronicle without changing core Arc's optional dependency boundary. */
export function withChronicle(builder: ArcApplicationBuilder, options: Partial<ChronicleRegistration> = {}): ArcApplicationBuilder {
    const registration = resolveRegistration(builder, options);
    const artifacts = new ChronicleArtifacts();
    for (const type of auditEventTypes) artifacts.register(type);
    const state: ChronicleState = { server: undefined, runtime: undefined };
    addRehearsalObserver(builder, state);
    addAuditDecorator(builder, state);
    const activator = resolveActivator(registration, state);
    if (activator) addActivationObserver(builder, artifacts);
    const routedTypes = new Set<Constructor>();
    addEventSourceValidation(builder, registration, artifacts, routedTypes);
    addArtifactObserver(builder, artifacts, routedTypes, activator);
    addRuntimeService(builder, { registration, artifacts, state, activator });
    addScopedServices(builder, artifacts);
    builder.addReadModelForCommandResolver(ChronicleReadModelForCommandResolver);
    builder.services.addScoped(ChronicleResponseHandler, async scope =>
        new ChronicleResponseHandler(await scope.resolve(ChronicleScopedStore)));
    builder.addCommandResponseValueHandler(ChronicleResponseHandler);
    builder.services.addScoped(ChronicleCommandKeyResolver);
    builder.addCommandKeyResolver(ChronicleCommandKeyResolver);
    builder.addCommandExecutionRunner(runChronicleCommand);
    builder.addCommandExecutionScope(() => new ChronicleCommandScope(registration.completionTimeoutMs));
    return builder;
}

declare module '@cratis/arc.core/fetch' {
    interface ArcBuilderExtensions {
        /** Attach Chronicle after importing @cratis/arc.chronicle. */
        withChronicle(options: Partial<ChronicleRegistration>): this;
    }
}

ArcApplicationBuilder.registerExtension('chronicle', withChronicle);
ArcApplicationBuilder.prototype.withChronicle = function (options: Partial<ChronicleRegistration>) {
    return this.extend('chronicle', options);
};
FetchArcApplicationBuilder.prototype.withChronicle = function (options: Partial<ChronicleRegistration>) {
    return this.extend('chronicle', options);
};
