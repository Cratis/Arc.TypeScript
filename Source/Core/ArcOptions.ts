// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import type { z } from 'zod';
import type { IntrospectionOptions } from './introspection/IntrospectionOptions.js';
import type { GeneratedApiOptions } from './GeneratedApiOptions.js';
import type { AuthenticationHandler } from './authentication/AuthenticationHandler.js';
import type { ClaimsTransformation } from './authentication/ClaimsTransformation.js';
import type { ForwardedIdentityOptions } from './authentication/forwardedIdentity/ForwardedIdentityOptions.js';
import type { OnBehalfOfOptions } from './authentication/onBehalfOf/OnBehalfOfOptions.js';
import type { RolesProvider } from './authentication/RolesProvider.js';
import type { AuthorizationPolicyRegistration } from './authorization/AuthorizationPolicy.js';
import type { CommandDefinition } from './commands/CommandDefinition.js';
import type { CommandContext } from './commands/CommandContext.js';
import type { AuthorizationCommandFilter } from './commands/AuthorizationCommandFilter.js';
import type { CommandPipelineFilter } from './commands/CommandPipelineFilter.js';
import type { CommandContextValuesProvider } from './commands/CommandContextValuesProvider.js';
import type { CommandExecutionScope } from './commands/CommandExecutionScope.js';
import type { CommandKeyResolver } from './commands/CommandKeyResolver.js';
import type { CommandResponseValueHandler } from './commands/CommandResponseValueHandler.js';
import type { CommandResult } from './commands/CommandResult.js';
import type { ReadModelForCommandResolver } from './commands/ReadModelForCommandResolver.js';
import type { ServiceIdentifier } from './dependencyInjection/ServiceIdentifier.js';
import type { ServiceRegistration } from './dependencyInjection/ServiceRegistration.js';
import type { ServiceRegistry } from './dependencyInjection/ServiceRegistry.js';
import type { CorrelationIdOptions } from './execution/CorrelationIdOptions.js';
import type { AvailabilityOptions } from './availability/AvailabilityService.js';
import type { ExecutionContext } from './execution/ExecutionContext.js';
import type { HostingOptions } from './http/HostingOptions.js';
import type { DevelopmentUser } from './identity/DevelopmentUser.js';
import type { IdentityDetailsProvider } from './identity/IdentityDetailsProvider.js';
import type { ObservableQueryOptions } from './queries/ObservableQueryOptions.js';
import type { QueryDefinition } from './queries/QueryDefinition.js';
import type { QueryRenderer } from './queries/QueryRenderer.js';
import type { AuthorizationQueryFilter } from './queries/AuthorizationQueryFilter.js';
import type { QueryPipelineFilter } from './queries/QueryPipelineFilter.js';
import type { ReadModelInterceptor } from './queries/ReadModelInterceptor.js';
import type { ObservableQueryDefinition } from './queries/observable/ObservableQueryDefinition.js';
import type { DevelopmentTenant } from './tenancy/DevelopmentTenant.js';
import type { DevelopmentContext } from './tenancy/DevelopmentContext.js';
import type { TenancyOptions } from './tenancy/TenancyOptions.js';
import type { LocalizationOptions } from './localization/LocalizationOptions.js';
import type { RehearsalDeclaration } from './rehearsals/RehearsalDefinition.js';
import type { SwitchingOptions } from './switching/SwitchingOptions.js';
import type { RoleReference } from './authorization/Role.js';
import type { Audit } from './auditing/Audit.js';

/** Options shared by the low-level Arc server and model-bound application builder. */
export interface ArcOptions {
    /** Opt in to request UI-language negotiation and framework validation descriptors. */
    localization?: LocalizationOptions;
    /** Correlation ID ingress and response header. */
    correlationId?: CorrelationIdOptions;
    /** Ordered tenant sources and trusted request resolver. */
    tenancy?: TenancyOptions;
    /** Convention-based command and query endpoints. */
    generatedApis?: GeneratedApiOptions;
    /** Observable query transport, admission, and emission settings. */
    query?: ObservableQueryOptions;
    /** Node hosting settings; standalone listener arguments override the configured URL. */
    hosting?: HostingOptions;
    /** Expose exception messages and stacks to HTTP callers; defaults to true only in Development environments. */
    exposeExceptionDetails?: boolean;
    /** Code-only discovery environment override; otherwise DOTNET_ENVIRONMENT, ASPNETCORE_ENVIRONMENT, then NODE_ENV. Does not change exception exposure. */
    environmentName?: string;
    /** Discovery endpoint access; anonymous only in Development by default. */
    introspection?: IntrospectionOptions;
    /** Enable development-only user and tenant providers, independently of discovery access and exception exposure. */
    development?: boolean;
    /** Roles the application declares beside the ones its commands and queries name, as values, classes or names; served by \`/.cratis/authorization\`. */
    roles?: readonly RoleReference[];
    /** Low-level command definitions. */
    commands?: readonly CommandDefinition<z.ZodType, unknown>[];
    /** Ordered authorization filters; always run before ordinary command filters and validator dependencies. */
    authorizationCommandFilters?: readonly ServiceIdentifier<AuthorizationCommandFilter>[];
    /** Ordered ordinary result-fragment filters, distinct from per-definition CommandFilter<T> callbacks. */
    commandPipelineFilters?: readonly ServiceIdentifier<CommandPipelineFilter>[];
    /** Ordered, scoped server-only response value handlers. */
    commandResponseValueHandlers?: readonly ServiceIdentifier<CommandResponseValueHandler>[];
    /** Ordered, scoped command value providers. */
    commandContextValuesProviders?: readonly ServiceIdentifier<CommandContextValuesProvider>[];
    /** Application key rules run before the default @key/getKey rule. */
    commandKeyResolvers?: readonly ServiceIdentifier<CommandKeyResolver>[];
    /** Ordered read-model sources used by explicit command parameter markers. */
    readModelForCommandResolvers?: readonly ServiceIdentifier<ReadModelForCommandResolver>[];
    /** Isolate ambient integration state for the whole validated command execution. */
    commandExecutionRunner?: (context: CommandContext, execute: () => Promise<CommandResult>) => Promise<CommandResult>;
    /** Scopes shared by every command, including commands compiled from decorated classes. */
    commandExecutionScopes?: readonly (() => CommandExecutionScope)[];
    /** Shared, cooperative compensation budget in milliseconds; defaults to 30 seconds. */
    commandCompensationTimeoutMs?: number;
    /** Registrations or an externally owned service registry. */
    services?: ServiceRegistry | readonly ServiceRegistration<unknown>[];
    /** Low-level snapshot query definitions. */
    queries?: readonly QueryDefinition<z.ZodType, unknown>[];
    /** Ordered scoped query admission filters; run before validators and performers. */
    authorizationQueryFilters?: readonly ServiceIdentifier<AuthorizationQueryFilter>[];
    /** Ordered scoped ordinary query result-fragment filters. */
    queryPipelineFilters?: readonly ServiceIdentifier<QueryPipelineFilter>[];
    /** Ordered scoped renderers; the first matching renderer owns the result. */
    queryRenderers?: readonly ServiceIdentifier<QueryRenderer>[];
    /** Ordered scoped interceptors applied to exact model types on every delivery. */
    readModelInterceptors?: readonly ServiceIdentifier<ReadModelInterceptor>[];
    /** Observable query definitions sharing the query pipeline and routes. */
    observableQueries?: readonly ObservableQueryDefinition<z.ZodType, unknown>[];
    /** Ordered Arc authentication handlers. */
    authentication?: readonly AuthenticationHandler[];
    /**
     * Verify the identity an ingress such as AuthProxy forwards and signs. When enabled, its verifier runs before the
     * `authentication` handlers, and behind it a rehearsal or availability overrides are trusted only under a version 3 proof.
     */
    forwardedIdentity?: ForwardedIdentityOptions;
    /**
     * Verify on-behalf forwards: an actor, such as a support person, acting on behalf of the forwarded user. The signed
     * forwarded identity verifier checks every forward against it; without it, a forward is not authenticated.
     */
    onBehalfOf?: OnBehalfOfOptions;
    /**
     * Ordered claims transformations run once per request on the authenticated principal, whichever handler (or host,
     * with `nativePrincipal`) authenticated it. Never run for an anonymous caller.
     */
    claimsTransformations?: readonly ClaimsTransformation[];
    /**
     * Ordered roles providers run after the claims transformations. The roles they return are added to the principal's,
     * without duplicates; nothing the credential carried is removed.
     */
    rolesProviders?: readonly RolesProvider[];
    /** Named authentication handlers, selected explicitly by @authorize({ schemes }). */
    authenticationSchemes?: Readonly<Record<string, AuthenticationHandler>>;
    /** Named policies checked at build time and evaluated in the command/query pipeline. */
    authorizationPolicies?: Readonly<Record<string, AuthorizationPolicyRegistration>>;
    /** Turns availability on: which parts exist for the caller, decided before authorization. Everything is available without it. */
    availability?: AvailabilityOptions;
    /** The rehearsals the application declares: stages inside the production deployment that a request can run in. */
    rehearsals?: readonly RehearsalDeclaration[];
    /** What callers may switch outside Development: rehearsals, availability overrides and the reported tenant selection. */
    switching?: SwitchingOptions;
    /** Where switching and availability override use are audited; defaults to a structured log entry and a span event. */
    audit?: Audit;
    /** Server-side error logger; never writes exception detail to a redacted response. */
    logger?: (error: unknown, correlationId: string) => void;
    /** Identity details provider for the /.cratis/me endpoint. */
    identityDetails?: IdentityDetailsProvider;
    /** Exclusive with authentication handlers; the adapter must supply a host-verified principal. */
    nativePrincipal?: boolean;
    /** Development-only user discovery providers; never enabled by default. */
    developmentUsers?: readonly ((context: ExecutionContext) => readonly DevelopmentUser[] | Promise<readonly DevelopmentUser[]>)[] |
        ((context: ExecutionContext) => readonly DevelopmentUser[] | Promise<readonly DevelopmentUser[]>);
    /** Development-only headers `GET /.cratis/context` asks a tool such as Lens to send with the selected user and tenant; never enabled by default. */
    developmentContext?: DevelopmentContext;
    /** Development-only tenant discovery providers; never enabled by default. */
    developmentTenants?: readonly ((context: ExecutionContext) => readonly DevelopmentTenant[] | Promise<readonly DevelopmentTenant[]>)[] |
        ((context: ExecutionContext) => readonly DevelopmentTenant[] | Promise<readonly DevelopmentTenant[]>);
}
