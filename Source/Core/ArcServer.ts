// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import { RequestLocalization } from './localization/RequestLocalization.js';
import { serverCatalogs, serverLocalization } from './localization/serverLocalization.js';
import { contextUiLanguage, explicitUiLanguage, hasLanguageContext, localizedExecution, uiLanguage } from './localization/uiLanguage.js';
import { AvailabilityService } from './availability/AvailabilityService.js';
import { AvailabilitySource } from './availability/AvailabilitySource.js';
import type { AvailabilityOverrideManifest } from './availability/AvailabilityOverrideManifest.js';
import type { Audit } from './auditing/Audit.js';
import { LoggingAudit } from './auditing/LoggingAudit.js';
import { Rehearsals } from './rehearsals/Rehearsals.js';
import { deprecatedSwitchingSettingsReports } from './switching/deprecatedSwitchingSettings.js';
import { Switching } from './switching/Switching.js';
import type { SwitchingCaller } from './switching/SwitchingCaller.js';
import type { RehearsalDefinition } from './rehearsals/RehearsalDefinition.js';
import { InvalidRehearsal } from './rehearsals/InvalidRehearsal.js';
import { authorized } from './authorization/authorized.js';
import { isDevelopmentEnvironment } from './execution/isDevelopmentEnvironment.js';
import type { CommandResult } from './commands/CommandResult.js';
import type { ExecutionContext } from './execution/ExecutionContext.js';
import type { QueryOptions } from './queries/QueryOptions.js';
import type { QueryResult } from './queries/QueryResult.js';
import type { ArcOptions } from './ArcOptions.js';
import { ownMetadata } from './reflection/ownMetadata.js';
import type { ArtifactMetadata } from './reflection/ArtifactMetadata.js';
import type { ClassType } from './reflection/ClassType.js';
import { encode } from './reflection/wireSchema.js';
import type { NativeRequestContext } from './http/NativeRequestContext.js';
import type { NativeRequestTransport } from './http/NativeRequestTransport.js';
import type { ForwardedIdentityHop } from './authentication/forwardedIdentity/hop/ForwardedIdentityHop.js';
import { validateOptions, validateRegistryOptions, validateTransportOptions } from './validateOptions.js';
import { handleRequest } from './http/handleRequest.js';
import { createRouteTable } from './http/createRouteTable.js';
import { authorizationManifest, rememberAuthorizationManifest } from './authorization/authorizationManifest.js';
import { resolveDiscoveryAccess } from './introspection/resolveDiscoveryAccess.js';
import type { DiscoveryAccess } from './introspection/DiscoveryAccess.js';
import { renderOpenApi } from './openApi/renderOpenApi.js';
import type { Operation } from './http/Operation.js';
import { commandResult } from './commands/createCommandResult.js';
import { queryResult } from './queries/createQueryResult.js';
import { recordFailure, withLateFailureReporter } from './execution/failureTracking.js';
import { Severity } from './validation/Severity.js';
import { ServiceRegistry } from './dependencyInjection/ServiceRegistry.js';
import { requestContext } from './execution/RequestContextStore.js';
import { isObservableOperation } from './queries/observable/ObservableOperation.js';
import { CommandOperationBoundary } from './commands/CommandOperationBoundary.js';
import { runOwned } from './execution/runOwned.js';
import { runInScope } from './execution/runInScope.js';
import type { RunInScopeOptions } from './execution/RunInScopeOptions.js';
import type { ServiceScope } from './dependencyInjection/ServiceScope.js';
import { runProvider } from './execution/runProvider.js';
import { disposeObservableServer } from './queries/observable/disposeObservableServer.js';
import type { ObservableQuerySession } from './queries/observable/ObservableQuerySession.js';
import { ObservableSessions } from './queries/observable/ObservableSessions.js';
import { ObservableLimits } from './queries/observable/ObservableLimits.js';
import { ObservableQueryHub } from './queries/observable/ObservableQueryHub.js';
import type { ObservableSocket } from './queries/observable/ObservableSocket.js';
import type { ResolvedConnectionContext } from './queries/observable/ResolvedConnectionContext.js';
import { registerObservableCleanup } from './queries/observable/observableCleanupFailures.js';
import { observeOperation } from './execution/observeOperation.js';
import { WellKnownTelemetryNames } from './execution/WellKnownTelemetryNames.js';
import type { ShutdownTransaction } from './dependencyInjection/ShutdownTransaction.js';
import { coordinateUpgradedSockets } from './queries/observable/upgradedSockets.js';
/** The gates rehearsals declare need the policies they name and, for availability gates, availability. */
function validateRehearsalGates(rehearsals: Rehearsals, options: ArcOptions): void {
    for (const policy of rehearsals.policies)
        if (!Object.hasOwn(options.authorizationPolicies ?? {}, policy))
            throw new InvalidRehearsal(`A rehearsal is authorized by the policy '${policy}', which is not registered in authorizationPolicies.`);
    if (rehearsals.usesAvailability && !options.availability)
        throw new InvalidRehearsal('A rehearsal is available for audiences, but the application does not configure availability.');
}

/** Get the execution context for the current request, if one exists. */
export function currentContext(): ExecutionContext | undefined { return requestContext.getStore(); }
enum OperationMode { Execute, Validate }
/** Arc command, query, and HTTP execution server. */
export class ArcServer {
    /** Registered command operations. */
    readonly commands: readonly Operation[];
    /** Registered query operations. */
    readonly queries: readonly Operation[];
    /** Operations keyed by HTTP route. */
    readonly routes: ReadonlyMap<string, Operation>;
    readonly #commandsByName: ReadonlyMap<string, Operation>;
    readonly #queriesByName: ReadonlyMap<string, Operation>;
    /** All root-owned endpoints and their allowed methods. Adapters use this for raw path dispatch. */
    readonly endpoints: ReadonlyMap<string, string>;
    /** @internal Immutable startup policy shared by every discovery endpoint. */
    readonly discoveryAccess: DiscoveryAccess;
    /** Server configuration. */
    readonly options: ArcOptions;
    /** Root service registry. */
    readonly services: ServiceRegistry;
    /** The declared rehearsals and the trust rules that decide which one a request runs in. */
    readonly switching: Switching;
    /** Where switching and override use are audited. */
    readonly audit: Audit;
    /** @internal Hosting transport budgets. */
    readonly observableLimits: ObservableLimits;
    /** @internal Admission of the immediate peer that forwards identity. */
    readonly forwardingHop: ForwardedIdentityHop;
    readonly #ownsServices: boolean;
    readonly #removeShutdownResource: () => void;
    /** @internal Optional Node WebSocket bridge shutdown. */
    closeWebSockets?: () => Promise<void>;
    /** @internal Register Node WebSocket transport and delivery with the shutdown owner. */
    coordinateWebSockets?: (transaction: ShutdownTransaction) => void;
    /** @internal A borrowed registry is never implicitly disposed by Arc. */
    get ownsServices(): boolean { return this.#ownsServices; }
    /** @internal A coordinated shutdown has started; host-upgraded sockets are no longer admitted. */
    get coordinatedShutdownStarted(): boolean { return this.#transaction !== undefined; }
    readonly #identitySchema: Record<string, unknown> | undefined;
    readonly #hub: ObservableQueryHub;
    readonly #sessions: ObservableSessions;
    #availability: AvailabilityService | undefined;
    readonly #generatedMetadata?: ReadonlyMap<ClassType, ArtifactMetadata>;
    #transaction: ShutdownTransaction | undefined;
    #closing: Promise<void> | undefined;

    /** Initialize the server and its command, query, and observable pipelines. */
    constructor(options: ArcOptions, generatedMetadata?: ReadonlyMap<ClassType, ArtifactMetadata>) {
        this.#generatedMetadata = generatedMetadata;
        const validated = validateOptions(options);
        this.options = validated.options;
        if (options.localization) serverLocalization.set(this, new RequestLocalization(options.localization));
        this.#identitySchema = validated.identitySchema;
        this.observableLimits = validated.observableLimits;
        this.forwardingHop = validated.forwardingHop;
        this.discoveryAccess = resolveDiscoveryAccess(this.options);
        const rehearsals = new Rehearsals(options.rehearsals);
        validateRehearsalGates(rehearsals, options);
        this.switching = new Switching(rehearsals, options.switching, isDevelopmentEnvironment(options),
            options.forwardedIdentity?.enabled === true, {
                isAvailableTo: async (caller, gates) => this.#availability?.isAvailableTo({ principal: caller.principal, tenantId: await caller.tenant() }, gates) ?? false,
                isAuthorizedBy: (caller, policy, rehearsal) => this.#isAuthorizedBy(caller, policy, rehearsal)
            });
        // A missing or failing application logger must not lose the warning or stop the server from starting.
        for (const report of deprecatedSwitchingSettingsReports(options.switching)) {
            if (options.logger) {
                try { void Promise.resolve(options.logger(new Error(report), '')).catch(() => console.warn(report)); }
                catch { console.warn(report); }
            } else console.warn(report);
        }
        this.audit = options.audit ?? new LoggingAudit();
        this.#ownsServices = !(options.services instanceof ServiceRegistry);
        this.services = options.services instanceof ServiceRegistry ? options.services : new ServiceRegistry(options.services);
        validateRegistryOptions(options, this.services);
        validateTransportOptions(options);
        const table = createRouteTable(options, this.discoveryAccess, context => this.#hub.observeHealth(context), options.availability ? {
            service: () => this.#availability,
            observe: (context, question) => new AvailabilitySource(this.#availability!, context, question)
        } : undefined);
        this.commands = table.commands;
        this.queries = table.queries;
        // Conflicting role declarations in one application are a startup error, not a first-request error,
        // and the manifest served later is the one validated here.
        rememberAuthorizationManifest(this, authorizationManifest([...this.commands, ...this.queries], options.roles));
        if (options.availability) this.#availability = new AvailabilityService(options.availability, [...table.commands, ...table.queries],
            options.generatedApis?.segmentsToSkipForRoute ?? 0);
        this.#commandsByName = new Map(this.commands.map(operation => [operation.fullyQualifiedName, operation]));
        this.#queriesByName = new Map(this.queries.map(operation => [operation.fullyQualifiedName, operation]));
        this.routes = table.routes;
        this.endpoints = table.endpoints;
        this.#hub = new ObservableQueryHub(this);
        this.#sessions = new ObservableSessions(options, this.services, this.observableLimits, () => this.#queriesByName);
        registerObservableCleanup(this, this.#sessions);
        this.#removeShutdownResource = this.services.addShutdownResource(transaction => {
            this.#transaction = transaction;
            this.#sessions.coordinateShutdown(transaction);
            this.#hub.coordinateShutdown(transaction);
            if (this.coordinateWebSockets) this.coordinateWebSockets(transaction);
            else if (this.closeWebSockets) transaction.release(Promise.resolve().then(() => this.closeWebSockets!()));
            // Fastify and Hono upgrade sockets themselves; close those transports before participant stop too.
            coordinateUpgradedSockets(this, transaction);
        });
    }

    /**
     * Run trusted host work in a borrowed scope without disposing it. Authority comes from the
     * scope's creation snapshot; only correlation and an additional cancellation signal can vary.
     * This is not an authorization mechanism. The caller must dispose the scope when work ends.
     */
    runInScope<T>(scope: ServiceScope, callback: () => T | Promise<T>,
        options?: RunInScopeOptions): Promise<T> {
        return runInScope(this.services, this.#generatedMetadata, scope, callback, options);
    }

    // A rehearsal's policy is evaluated like an operation's: in a service scope, failing closed on any error.
    async #isAuthorizedBy(caller: SwitchingCaller, policy: string, rehearsal: RehearsalDefinition): Promise<boolean> {
        try {
            const context: ExecutionContext = { correlationId: caller.correlationId ?? '', principal: caller.principal, tenantId: await caller.tenant(),
                signal: new AbortController().signal, allowedSeverity: Severity.Warning };
            return await runProvider(this.services, this.#generatedMetadata, context, () =>
                authorized({ policy }, context, this.options.authorizationPolicies ?? {}, { name: rehearsal.name }, rehearsal));
        } catch (error) {
            try { await this.options.logger?.(new Error(`The authorization policy '${policy}' of the rehearsal '${rehearsal.name}' could not be evaluated`,
                { cause: error }), caller.correlationId ?? ''); }
            catch { /* A failing logger never opens the gate. */ }
            return false;
        }
    }

    /** Decides what is available to a caller; undefined when the server does not use availability. */
    get availability(): AvailabilityService | undefined { return this.#availability; }

    /** The entries availability overrides are encoded against; undefined when the server does not use availability. */
    async overrideManifest(): Promise<AvailabilityOverrideManifest | undefined> { return this.#availability?.overrideManifest(); }

    private runScoped(operation: Operation, input: unknown, context: ExecutionContext, options?: QueryOptions,
        mode = OperationMode.Execute): Promise<CommandResult | QueryResult> {
        if (operation.kind === 'command' && CommandOperationBoundary.attempt(this))
            return Promise.resolve(commandResult(context,
                { exceptionMessages: ['Nested commands are unsupported in command operations'] }));
        const run = () => runOwned(this.services, this.#generatedMetadata, context, async () => {
            try {
                if (mode === OperationMode.Validate) return await operation.validateCommand!(input, context);
                return await operation.run(input, context, options);
            }
            catch (error) {
                const result = operation.kind === 'command'
                    ? commandResult(context, { exceptionMessages: [String(error)] })
                    : queryResult(context, { exceptionMessages: [String(error)] });
                recordFailure(result, error);
                return result;
            }
        }, result => result.isSuccess, (error, previous) => {
            const result = operation.kind === 'command'
                ? commandResult(context, { ...previous, response: undefined,
                    exceptionMessages: [...previous?.exceptionMessages ?? [], String(error)] })
                : queryResult(context, { ...previous, data: undefined,
                    exceptionMessages: [...previous?.exceptionMessages ?? [], String(error)] });
            recordFailure(result, error, previous);
            return result;
        });
        const name = operation.kind === 'query' ? WellKnownTelemetryNames.queryPerformSpan :
            mode === OperationMode.Validate ? WellKnownTelemetryNames.commandValidateSpan : WellKnownTelemetryNames.commandExecuteSpan;
        const traced = () => observeOperation(name, context, operation.fullyQualifiedName, run);
        const execute = () => withLateFailureReporter(error => {
            try { Promise.resolve(this.options.logger?.(error, context.correlationId)).catch(() => {}); }
            catch { /* A failing logger must not cause an unhandled late cleanup failure. */ }
        }, traced);
        return operation.kind === 'command' ? CommandOperationBoundary.command(this, execute) : execute();
    }

    /** Close observable sessions and owned services; a borrowed registry stays caller-owned. */
    dispose(): Promise<void> {
        if (this.#ownsServices) {
            try { this.services.assertCanDispose(); }
            catch (error) {
                // Without participants, owned work keeps the original order: transport teardown, then the self-join rejection.
                if (!this.#transaction && !this.services.hasShutdownParticipants) return this.disposeUncoordinated();
                return Promise.reject(error);
            }
        }
        else if (this.#transaction && !this.services.inShutdownParticipant) {
            // A borrowed server joins its registry's shutdown; reject a self-join without caching it.
            try { this.services.assertCanDispose(); }
            catch (error) { return Promise.reject(error); }
        }
        if (this.#closing) return this.#closing;
        // Only an owned registry's shutdown starts here; a borrowed registry stays open for its owner.
        const participants = this.#ownsServices && this.services.freezeShutdownParticipants();
        if (this.#transaction && !this.#ownsServices) {
            if (!this.services.inShutdownParticipant) return this.#closing = this.services.dispose();
            const failures: unknown[] = [];
            const sessions = this.#sessions.coordinatedSessions.map(session => session.close());
            return this.#closing = Promise.all([
                this.#transaction.settle('release', error => { failures.push(error); }),
                Promise.allSettled(sessions).then(outcomes => {
                    failures.push(...outcomes.filter(outcome => outcome.status === 'rejected').map(outcome => outcome.reason));
                })
            ]).then(() => {
                if (failures.length === 1) throw failures[0];
                if (failures.length) throw new AggregateError(failures, 'Observable query shutdown failed');
            });
        }
        if (this.#transaction || this.#ownsServices && participants)
            return this.#closing = this.services.dispose();
        // With no participants, run the original transport-first teardown.
        const local = this.disposeUncoordinated();
        if (this.#ownsServices) return this.#closing = local;
        // A locally disposed server no longer participates in its borrowed registry's shutdown.
        void local.then(this.#removeShutdownResource, this.#removeShutdownResource);
        return this.#closing = local;
    }
    /** The original dispose, kept verbatim (including its async wrapper) for shutdown without participants. */
    private async disposeUncoordinated(): Promise<void> {
        return disposeObservableServer(this.#hub, this.#sessions,
            this.closeWebSockets ? () => this.closeWebSockets?.() ?? Promise.resolve() : undefined, this.services, this.#ownsServices);
    }
    /** @internal Look up a query by its namespace-qualified name for hosting transports. */
    queryOperation(name: string): Operation | undefined { return this.#queriesByName.get(name); }

    /** Open one query pipeline and service scope until its subscription ends. Caller must close it. */
    openObservableQuery(name: string, input: unknown, context: ExecutionContext, options?: QueryOptions): Promise<ObservableQuerySession> {
        return this.openObservableSubscription(name, input, context, options, false);
    }

    /** @internal Let the initial SSE stream handle startup failures without logging query arguments. */
    openInitialSseQuery(name: string, input: unknown, context: ExecutionContext, options: QueryOptions): Promise<ObservableQuerySession> {
        return this.openObservableSubscription(name, input, context, options, true);
    }

    private openObservableSubscription(name: string, input: unknown, context: ExecutionContext,
        options: QueryOptions | undefined, throwOnOpeningFailure: boolean): Promise<ObservableQuerySession> {
        const needsLanguage = !hasLanguageContext(context) && (serverLocalization.has(this) || explicitUiLanguage() !== undefined);
        const sessionContext = needsLanguage ? this.directContext(context) : context;
        return this.#sessions.openSession(name, input, sessionContext, options, 'subscription', throwOnOpeningFailure);
    }

    /** @internal Admission check for hosting adapters. */
    canAdmitObservableHubConnection(context: ExecutionContext): boolean { return this.#hub.canAdmit(context); }

    /** @internal Multiplexed socket entry point shared by Node hosts. */
    handleObservableHubSocket(request: Request, transport: ObservableSocket, native?: NativeRequestContext,
        resolved?: ResolvedConnectionContext): Promise<void> {
        return this.#hub.webSocket(request, transport, native, resolved);
    }

    /** Look up a catalog entry for the current or explicitly supplied UI tag. */
    message(id: string, tag = uiLanguage()): string | undefined {
        return serverCatalogs.get(this)?.message(id, tag, serverLocalization.get(this)?.policy);
    }

    private directContext(context: ExecutionContext): ExecutionContext {
        const policy = serverLocalization.get(this)?.policy;
        const tag = explicitUiLanguage() ?? contextUiLanguage(context) ?? policy?.fallback;
        return Object.freeze(localizedExecution(context, tag, policy !== undefined));
    }

    private operationFor(command: object): Operation {
        const type = command.constructor;
        if (!ownMetadata(type as never).command) throw new Error(`Not an Arc command: ${type.name}`);
        const matches = this.commands.filter(item => item.name === type.name);
        if (matches.length !== 1) throw new Error(`Ambiguous or unregistered Arc command: ${type.name}`);
        return matches[0]!;
    }

    /** Execute a decorated command instance through the ordinary direct-call pipeline. */
    async execute(command: object, context: ExecutionContext): Promise<CommandResult> {
        return this.executeCommand(this.operationFor(command).fullyQualifiedName, encode(command), context);
    }
    /** Validate a decorated command without running provide, handle, or execution scopes. */
    async validate(command: object, context: ExecutionContext): Promise<CommandResult> {
        return this.validateCommand(this.operationFor(command).fullyQualifiedName, encode(command), context);
    }
    /** Execute a registered command by its fully qualified name. */
    async executeCommand(name: string, input: unknown, context: ExecutionContext): Promise<CommandResult> {
        const operation = this.#commandsByName.get(name);
        if (!operation) throw new Error(`Unknown command: ${name}`);
        return this.runScoped(operation, input, this.directContext(context)) as Promise<CommandResult>;
    }
    /** Validate a registered command by its fully qualified name, without running its handler. */
    async validateCommand(name: string, input: unknown, context: ExecutionContext): Promise<CommandResult> {
        const operation = this.#commandsByName.get(name);
        if (!operation) throw new Error(`Unknown command: ${name}`);
        return this.runScoped(operation, input, this.directContext(context), undefined, OperationMode.Validate) as Promise<CommandResult>;
    }
    /** Perform a registered query by its fully qualified name. */
    async performQuery(name: string, input: unknown, context: ExecutionContext, options?: QueryOptions): Promise<QueryResult> {
        const operation = this.#queriesByName.get(name);
        if (!operation) throw new Error(`Unknown query: ${name}`);
        const execution = this.directContext({ ...context, allowedSeverity: Severity.Warning });
        if (!isObservableOperation(operation)) return this.runScoped(operation, input, execution, options) as Promise<QueryResult>;
        const session = await this.openObservableQuery(name, input, execution, options);
        try { return session.rejection ?? await session.current() ?? queryResult(execution, { isReady: false }); }
        finally { await session.close(); }
    }

    /** Dispatch a request through the shared HTTP pipeline. With a lazy native context, pass wire metadata
     * separately so SSE GET subscriptions can check Origin before invoking the native principal provider. */
    async handle(request: Request,
        native?: NativeRequestContext | (() => NativeRequestContext | Promise<NativeRequestContext>),
        transport?: NativeRequestTransport): Promise<Response | null> {
        return handleRequest(this, {
            identitySchema: this.#identitySchema,
            hubHttp: (incoming, context, wire) => this.#hub.http(incoming, context, wire),
            runProvider: (context, callback) => runProvider(this.services, this.#generatedMetadata, context, callback),
            runScoped: (operation, input, context, options) => this.runScoped(operation, input, context, options),
            validateCommand: (operation, input, context) => this.runScoped(operation, input, context, undefined,
                OperationMode.Validate) as Promise<CommandResult>,
            openSession: (name, input, context, options, admission) => this.#sessions.openSession(name, input, context, options, admission),
            reserveSession: (session, context) => this.#sessions.reserveSession(session, context)
        }, request, native, transport);
    }
    /** Render the OpenAPI document for registered commands and queries. */
    openApi(): Record<string, unknown> { return renderOpenApi(this.commands, this.queries, this.options); }
}
