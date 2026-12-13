// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import { MessageCatalogs } from './localization/MessageCatalog.js';
import type { MessageCatalog } from './localization/MessageCatalog.js';
import { serverCatalogs } from './localization/serverLocalization.js';
import { ServiceLifetime } from './dependencyInjection/ServiceLifetime.js';
import type { ArcOptions } from './ArcOptions.js';
import type { ArcBuilderExtensions } from './fetch.js';
import type { CratisConfiguration } from './configuration/loadConfiguration.js';
import { ArcApplicationServices } from './dependencyInjection/ArcApplicationServices.js';
import type { FetchArcApplication } from './FetchArcApplication.js';
import { ArcServer } from './ArcServer.js';
import { buildRegistered } from './build/buildRegistered.js';
import { ownMetadata } from './reflection/ownMetadata.js';
import { registerGeneratedMetadata, withGeneratedMetadata } from './reflection/registerGeneratedMetadata.js';
import type { ArtifactMetadata } from './reflection/ArtifactMetadata.js';
import type { GeneratedMetadata } from './reflection/GeneratedArtifactMetadata.js';
import type { ClassType } from './reflection/ClassType.js';
import type { Artifact } from './reflection/Artifact.js';
import type { ServiceIdentifier } from './dependencyInjection/ServiceIdentifier.js';
import type { CommandResponseValueHandler } from './commands/CommandResponseValueHandler.js';
import type { CommandContextValuesProvider } from './commands/CommandContextValuesProvider.js';
import type { CommandKeyResolver } from './commands/CommandKeyResolver.js';
import type { QueryRenderer } from './queries/QueryRenderer.js';
import type { AuthorizationQueryFilter } from './queries/AuthorizationQueryFilter.js';
import type { QueryPipelineFilter } from './queries/QueryPipelineFilter.js';
import type { ReadModelInterceptor } from './queries/ReadModelInterceptor.js';
import type { ReadModelForCommandResolver } from './commands/ReadModelForCommandResolver.js';
import type { CommandContext } from './commands/CommandContext.js';
import type { AuthorizationCommandFilter } from './commands/AuthorizationCommandFilter.js';
import type { CommandPipelineFilter } from './commands/CommandPipelineFilter.js';
import type { CommandResult } from './commands/CommandResult.js';
import type { CommandExecutionScope } from './commands/CommandExecutionScope.js';
import type { AuthorizationPolicyRegistration } from './authorization/AuthorizationPolicy.js';
import type { PolicyClass } from './PolicyClass.js';
import { isIdentityDetailsProvider } from './identity/discoverIdentityDetails.js';
import type { RehearsalDeclaration } from './rehearsals/RehearsalDefinition.js';
import type { Audit } from './auditing/Audit.js';
import { LoggingAudit } from './auditing/LoggingAudit.js';

const isPolicyClass = (policy: AuthorizationPolicyRegistration): policy is AuthorizationPolicyRegistration & PolicyClass =>
    Boolean(policy.prototype) && typeof policy.prototype.authorize === 'function';
const artifactMarkers = ['command', 'readModel', 'lifetime', 'validatorTarget', 'responseValueHandler', 'queryRenderer', 'readModelInterceptor',
    'authorizationCommandFilter', 'commandPipelineFilter', 'authorizationQueryFilter', 'queryPipelineFilter'] as const;
const isArcArtifact = (metadata: ArtifactMetadata): boolean => artifactMarkers.some(marker => metadata[marker]);

/** Collect decorated artifacts and their services into one executable application. */
// Interface merging exposes integration-owned methods without depending on optional packages in core.
// eslint-disable-next-line @typescript-eslint/no-empty-object-type, @typescript-eslint/no-unsafe-declaration-merging
export interface ArcApplicationBuilder extends ArcBuilderExtensions {}
// eslint-disable-next-line @typescript-eslint/no-unsafe-declaration-merging
export class ArcApplicationBuilder {
    readonly services = new ArcApplicationServices();
    readonly #artifacts: Artifact[] = [];
    readonly #authorizationCommandFilters: ServiceIdentifier<AuthorizationCommandFilter>[] = [];
    readonly #commandPipelineFilters: ServiceIdentifier<CommandPipelineFilter>[] = [];
    readonly #authorizationQueryFilters: ServiceIdentifier<AuthorizationQueryFilter>[] = [];
    readonly #queryPipelineFilters: ServiceIdentifier<QueryPipelineFilter>[] = [];
    readonly #responseHandlers: ServiceIdentifier<CommandResponseValueHandler>[] = [];
    readonly #valueProviders: ServiceIdentifier<CommandContextValuesProvider>[] = [];
    readonly #keyResolvers: ServiceIdentifier<CommandKeyResolver>[] = [];
    readonly #queryRenderers: ServiceIdentifier<QueryRenderer>[] = [];
    readonly #readModelInterceptors: ServiceIdentifier<ReadModelInterceptor>[] = [];
    readonly #readModelResolvers: ServiceIdentifier<ReadModelForCommandResolver>[] = [];
    readonly #artifactObservers: ((type: ClassType) => boolean)[] = [];
    readonly #observedTypes = new Set<ClassType>();
    /** Discovered classes no observer claimed yet; an integration added later may still claim them. */
    readonly #unclaimedTypes = new Set<ClassType>();
    readonly #commandRunners: ((context: CommandContext, execute: () => Promise<CommandResult>) => Promise<CommandResult>)[] = [];
    readonly #commandScopes: (() => CommandExecutionScope)[] = [];
    readonly #builtObservers: ((server: ArcServer) => void)[] = [];
    readonly #policies = new Map<string, AuthorizationPolicyRegistration>();
    readonly #identityProviders: ClassType[] = [];
    readonly #catalogs = new MessageCatalogs();
    readonly #rehearsals: RehearsalDeclaration[] = [];
    readonly #auditDecorators: ((inner: Audit) => Audit)[] = [];
    #built = false;

    /**
     * Wrap where switching and override use are audited, for instance to also append the trail to an event log. Decorators
     * wrap the configured audit, or the default `LoggingAudit`, in registration order.
     */
    addAuditDecorator(decorate: (inner: Audit) => Audit): this {
        if (this.#built) throw new Error('Decorate the audit before building');
        this.#auditDecorators.push(decorate);
        return this;
    }

    /**
     * Declare a rehearsal: a stage inside the production deployment that an authorized request can run in, with its own
     * configuration and an availability preset applied on top of production's. Names are checked when the application is built.
     */
    addRehearsal(name: string, preset: Omit<RehearsalDeclaration, 'name'> = {}): this {
        if (this.#built) throw new Error('Declare rehearsals before building');
        this.#rehearsals.push({ ...preset, name });
        return this;
    }

    /** Copy and register application message translations before building the host. */
    addCatalog(catalog: MessageCatalog): this {
        if (this.#built) throw new Error('Register message catalogs before building');
        this.#catalogs.add(catalog);
        return this;
    }
    readonly #namespaces = new Map<ClassType, string>();
    protected generatedMetadata?: ReadonlyMap<ClassType, ArtifactMetadata>;
    constructor(private readonly options: ArcOptions = {}, readonly configuration: CratisConfiguration = {}) {}
    /** Install an optional integration registered by its explicit package import. */
    extend<T>(name: string, options: T): this {
        const extension = ArcApplicationBuilder.extensions().get(name);
        if (!extension) throw new Error(`Import @cratis/arc.${name} before calling with${name[0]!.toUpperCase()}${name.slice(1)}()`);
        extension(this, options);
        return this;
    }
    /** Register an integration across independently loaded copies of the core package. */
    static registerExtension<T, TBuilder extends ArcApplicationBuilder>(name: string, install: (builder: TBuilder, options: T) => void): void {
        const registry = this.extensions();
        const existing = registry.get(name);
        if (existing === install) return;
        if (existing) throw new Error(`Conflicting Arc integration registration: ${name}`);
        registry.set(name, install as unknown as (builder: ArcApplicationBuilder, options: unknown) => void);
    }
    private static extensions(): Map<string, (builder: ArcApplicationBuilder, options: unknown) => void> {
        const key = Symbol.for('cratis.arc.builder.extensions');
        const global = globalThis as typeof globalThis & { [key: symbol]: unknown };
        if (!global[key]) global[key] = new Map<string, (builder: ArcApplicationBuilder, options: unknown) => void>();
        return global[key] as Map<string, (builder: ArcApplicationBuilder, options: unknown) => void>;
    }
    /** Install source-generated bindings before adding or discovering artifacts. */
    useGeneratedMetadata(metadata: GeneratedMetadata): this {
        if (this.#built || this.#artifacts.length) throw new Error('Register generated metadata before artifacts');
        this.generatedMetadata = registerGeneratedMetadata(metadata);
        return this;
    }
    /** Add a command authorization filter resolved from each operation scope. */
    addAuthorizationCommandFilter(token: ServiceIdentifier<AuthorizationCommandFilter>): this {
        this.#authorizationCommandFilters.push(token);
        return this;
    }
    /** Add an ordinary command result-fragment filter resolved from each operation scope. */
    addCommandPipelineFilter(token: ServiceIdentifier<CommandPipelineFilter>): this {
        this.#commandPipelineFilters.push(token);
        return this;
    }
    /** Add a scoped query authorization filter. */
    addAuthorizationQueryFilter(token: ServiceIdentifier<AuthorizationQueryFilter>): this {
        this.#authorizationQueryFilters.push(token);
        return this;
    }
    /** Add a scoped ordinary query filter. */
    addQueryPipelineFilter(token: ServiceIdentifier<QueryPipelineFilter>): this {
        this.#queryPipelineFilters.push(token);
        return this;
    }
    /** Add an ordered scoped response handler registered in services. */
    addCommandResponseValueHandler(token: ServiceIdentifier<CommandResponseValueHandler>): this {
        this.#responseHandlers.push(token);
        return this;
    }
    /** Add an ordered scoped context value provider registered in services. */
    addCommandContextValuesProvider(token: ServiceIdentifier<CommandContextValuesProvider>): this {
        this.#valueProviders.push(token);
        return this;
    }
    /** Add a key resolver before the built-in @key/getKey resolver. */
    addCommandKeyResolver(token: ServiceIdentifier<CommandKeyResolver>): this {
        this.#keyResolvers.push(token);
        return this;
    }
    /** Add an ordered scoped query renderer registered in services. */
    addQueryRenderer(token: ServiceIdentifier<QueryRenderer>): this { this.#queryRenderers.push(token); return this; }
    /** Add an ordered scoped read-model interceptor registered in services. */
    addReadModelInterceptor(token: ServiceIdentifier<ReadModelInterceptor>): this { this.#readModelInterceptors.push(token); return this; }
    /** Add a source for command-keyed read models (Chronicle, MongoDB, or an application source). */
    addReadModelForCommandResolver(token: ServiceIdentifier<ReadModelForCommandResolver>): this {
        this.#readModelResolvers.push(token);
        return this;
    }
    /**
     * Admit and observe integration-owned artifacts, including types another observer claimed before this one was added.
     * @param observer - Returns true when it claims the type.
     * @param claimEarlierDiscoveries - Also offer discovered classes no observer claimed before this one was added.
     */
    addArtifactObserver(observer: (type: ClassType) => boolean, claimEarlierDiscoveries = false): this {
        this.#artifactObservers.push(observer);
        withGeneratedMetadata(this.generatedMetadata, () => {
            for (const type of this.#observedTypes) observer(type);
            if (claimEarlierDiscoveries) for (const type of [...this.#unclaimedTypes]) {
                if (!observer(type)) continue;
                this.#unclaimedTypes.delete(type);
                this.#observedTypes.add(type);
            }
        });
        return this;
    }
    /** Wrap validated command execution in an ordered asynchronous context. */
    addCommandExecutionRunner(runner: (context: CommandContext, execute: () => Promise<CommandResult>) => Promise<CommandResult>): this {
        this.#commandRunners.push(runner);
        return this;
    }
    /** Enroll an execution scope in every command, including decorated commands. */
    addCommandExecutionScope(create: () => CommandExecutionScope): this {
        this.#commandScopes.push(create);
        return this;
    }
    /** Bind integrations that need the compiled server before any client observations begin. */
    addBuiltObserver(observer: (server: ArcServer) => void): this {
        this.#builtObservers.push(observer);
        return this;
    }
    /** Register a unique named authorization policy before building the application. */
    addAuthorizationPolicy(name: string, policy: AuthorizationPolicyRegistration): this {
        if (this.#isInvalidPolicy(name, policy)) throw new Error(`Invalid or duplicate authorization policy: ${name}`);
        if (isPolicyClass(policy)) this.#ensureScopedPolicyService(name, policy);
        this.#policies.set(name, policy);
        return this;
    }
    #isInvalidPolicy(name: string, policy: AuthorizationPolicyRegistration): boolean {
        return !name.trim() || typeof policy !== 'function' || this.#policies.has(name) ||
            Object.hasOwn(this.options.authorizationPolicies ?? {}, name);
    }
    #ensureScopedPolicyService(name: string, type: PolicyClass): void {
        const registrations = [...Array.isArray(this.options.services) ? this.options.services : [], ...this.services.registrations];
        const existing = registrations.find(registration => registration.token === type);
        if (existing && existing.lifetime !== ServiceLifetime.Scoped)
            throw new Error(`Authorization policy ${name} must be scoped`);
        if (!existing) this.services.addScoped(type);
    }
    /** Add explicitly named decorated artifacts; reject undecorated classes. */
    add(...types: ClassType[]): this {
        return withGeneratedMetadata(this.generatedMetadata, () => {
            for (const type of types) {
                const metadata = ownMetadata(type);
                if (!this.register(type, metadata.namespace ?? '')) throw new Error(`Not an Arc artifact: ${type.name}`);
            }
            return this;
        });
    }
    /** @param retainUnclaimed - Keep an unclaimed discovered class for integrations added later. */
    protected register(type: ClassType, namespace: string, retainUnclaimed = false): boolean {
        const external = this.#notifyObservers(type);
        const metadata = ownMetadata(type);
        if (isIdentityDetailsProvider(type)) return this.#registerIdentityProvider(type);
        if (!isArcArtifact(metadata)) {
            if (external) this.#observedTypes.add(type);
            else if (retainUnclaimed) this.#unclaimedTypes.add(type);
            return external;
        }
        this.#registerArtifact(type, metadata.namespace ?? namespace);
        return true;
    }
    #registerIdentityProvider(type: ClassType): boolean {
        if (!this.#identityProviders.includes(type)) this.#identityProviders.push(type);
        this.#observedTypes.add(type);
        return true;
    }
    #notifyObservers(type: ClassType): boolean {
        let claimed = false;
        for (const observer of this.#artifactObservers) if (observer(type)) claimed = true;
        return claimed;
    }
    #registerArtifact(type: ClassType, effective: string): void {
        const previous = this.#namespaces.get(type);
        if (previous !== undefined && previous !== effective) {
            throw new Error(`Conflicting namespaces for ${type.name}: ${previous} and ${effective}`);
        }
        if (previous === undefined) {
            this.#namespaces.set(type, effective);
            this.#artifacts.push({ type, namespace: effective });
        }
        this.#observedTypes.add(type);
    }
    /** File discovery is supported only by the Node entry. */
    async discover(_root: URL, _options?: { rootNamespace?: string }): Promise<this> {
        void _options;
        throw new Error('Arc discovery requires the Node application builder');
    }
    /** Compile artifacts and preflight their declared dependencies. */
    build(): Promise<FetchArcApplication> {
        return withGeneratedMetadata(this.generatedMetadata, () => this.buildRegistered());
    }
    private async buildRegistered(): Promise<FetchArcApplication> {
        if (this.#built) throw new Error('Arc application builder can be built only once');
        this.#built = true;
        const declared = this.#rehearsals.length ? { ...this.options, rehearsals: [...this.options.rehearsals ?? [], ...this.#rehearsals] } : this.options;
        const options = this.#auditDecorators.length
            ? { ...declared, audit: this.#auditDecorators.reduce((audit, decorate) => decorate(audit), declared.audit ?? new LoggingAudit()) } : declared;
        return buildRegistered({ options, services: this.services, artifacts: this.#artifacts,
            authorizationCommandFilters: this.#authorizationCommandFilters, commandPipelineFilters: this.#commandPipelineFilters,
            authorizationQueryFilters: this.#authorizationQueryFilters, queryPipelineFilters: this.#queryPipelineFilters,
            responseHandlers: this.#responseHandlers, valueProviders: this.#valueProviders, keyResolvers: this.#keyResolvers,
            queryRenderers: this.#queryRenderers, readModelInterceptors: this.#readModelInterceptors,
            readModelResolvers: this.#readModelResolvers, commandRunners: this.#commandRunners, commandScopes: this.#commandScopes,
            builtObservers: [server => { serverCatalogs.set(server, this.#catalogs); }, ...this.#builtObservers], policies: this.#policies, identityProviders: this.#identityProviders,
            generatedMetadata: this.generatedMetadata });
    }
}
