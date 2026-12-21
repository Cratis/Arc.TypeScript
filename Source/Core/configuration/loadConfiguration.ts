// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';
import { TenantResolverType } from '../tenancy/TenantResolverType.js';

const boolean = z.preprocess(value => typeof value === 'string' && /^(true|false)$/i.test(value) ? value.toLowerCase() === 'true' : value, z.boolean());
const integer = (minimum: number) => z.preprocess(value => typeof value === 'string' && /^\d+$/.test(value) ? Number(value) : value, z.number().int().min(minimum));
const interval = z.preprocess(value => {
    if (typeof value !== 'string' || !/^\d{2}:[0-5]\d:[0-5]\d(?:\.\d{1,7})?$/.test(value)) return value;
    const [hours, minutes, seconds] = value.split(':');
    return Number(hours) * 3_600_000 + Number(minutes) * 60_000 + Math.round(Number(seconds) * 1000);
}, integer(0));
const generatedApis = z.object({ routePrefix: z.string().optional(), segmentsToSkipForRoute: integer(0).optional(),
    includeCommandNameInRoute: boolean.optional(), includeQueryNameInRoute: boolean.optional(),
    enableQueryHttpMethod: boolean.optional(), openApiVersion: z.string().optional() });
const tenancy = z.object({ httpHeader: z.string().min(1).optional(),
    resolverType: z.enum(TenantResolverType).optional(),
    baseDomain: z.string().optional(), queryParameter: z.string().optional(), claimType: z.string().optional(),
    fixedTenantId: z.string().optional(), required: boolean.optional(), membershipClaim: z.string().optional() });
const query = z.object({ keepAliveIntervalMs: interval.optional(),
    maxObservableSubscriptions: integer(1).optional(), maxObservableSubscriptionsPerCaller: integer(1).optional(),
    maxObservableHubConnections: integer(1).optional(), maxObservableHubConnectionsPerCaller: integer(1).optional(),
    maxObservableHubSubscriptionsPerConnection: integer(1).optional(), maxObservableInboundFrames: integer(1).optional(),
    maxObservableOutboundFrames: integer(1).optional(), maxObservablePendingEmissions: integer(1).optional(),
    maxObservableInboundFrameBytes: integer(1).optional(), maxObservableOutboundFrameBytes: integer(1).optional(),
    maxObservableTombstones: integer(1).optional(), observableHandshakeTimeoutMs: integer(1).optional(),
    observableShutdownTimeoutMs: integer(1).optional(), enableObservableHealth: boolean.optional(),
    singleRequestSubscribe: boolean.optional() });
const hosting = z.object({ applicationUrl: z.string().min(1).optional(), maxBodyBytes: integer(1).optional() });
const introspection = z.object({ enabled: boolean.optional(), requireAuthentication: boolean.optional(), roles: z.string().optional() });
// Environment variables bind an array as a section keyed by index (`Keys__0__KeyId`).
const indexed = (value: unknown): unknown => {
    if (!isSection(value)) return value;
    const entries = Object.entries(value);
    if (!entries.every(([key]) => /^(0|[1-9]\d*)$/.test(key))) return value;
    return entries.sort(([left], [right]) => Number(left) - Number(right)).map(([, item]) => item);
};
// The deprecated role settings: a comma-separated string or a list, null meaning not set. A value of another shape fails.
// An empty object is not an empty list: it fails instead of silently dropping the restriction.
const unsetWhenNull = (value: unknown): unknown => value === null ? undefined
    : value && typeof value === 'object' && !Array.isArray(value) && Object.keys(value).length === 0 ? value : indexed(value);
const roleList = z.preprocess(unsetWhenNull, z.union([z.string(), z.array(z.string())]).optional());
// OverridePermission and OverrideRoles grant nothing: whatever they hold is passed on untouched, never coerced or refused,
// and the startup report reads it as an unknown value, reporting what it cannot read.
const inertPermission = z.preprocess(value => value === null ? undefined : value, z.custom<string>().optional());
const inertRoles = z.preprocess(unsetWhenNull, z.custom<string | string[]>().optional());
const switching = z.object({ allowTenantSwitching: boolean.optional(), allowRehearsalSwitching: boolean.optional(),
    rehearsalRoles: roleList, overrideRoles: inertRoles, overridePermission: inertPermission });
const clientCertificate = z.object({ required: boolean.optional(), trustedCertificateAuthoritiesPath: z.string().optional(),
    allowedDnsNames: z.preprocess(indexed, z.array(z.string())).optional(), reloadIntervalSeconds: integer(5).optional() });
const forwardedIdentityV2 = z.object({ audience: z.string().optional(), realmIssuer: z.string().optional(),
    keys: z.preprocess(indexed, z.array(z.object({ keyId: z.string(), publicKeyPem: z.string() }))).optional(),
    nonceStore: z.literal('process-local').optional() });
const forwardedIdentity = z.object({ enabled: boolean.optional(), audience: z.string().optional(),
    keys: z.preprocess(indexed, z.array(z.object({ keyId: z.string(), secretBase64: z.string() }))).optional(),
    clientCertificate: clientCertificate.optional(), v2: forwardedIdentityV2.optional() });
const onBehalfOf = z.object({ enabled: boolean.optional(), issuer: z.string().optional(), audience: z.string().optional(),
    service: z.string().optional(), clockSkewSeconds: integer(0).optional(),
    signingKeys: z.preprocess(indexed, z.array(z.object({ keyId: z.string(), publicKeyPem: z.string() }))).optional() });
const arc = z.object({ development: boolean.optional(), exposeExceptionDetails: boolean.optional(),
    introspection: introspection.optional(), switching: switching.optional(), forwardedIdentity: forwardedIdentity.optional(),
    onBehalfOf: onBehalfOf.optional(),
    correlationId: z.object({ httpHeader: z.string().min(1).optional() }).optional(), tenancy: tenancy.optional(),
    generatedApis: generatedApis.optional(), query: query.optional(), hosting: hosting.optional() });
const chronicle = z.object({ connectionString: z.string().min(1).optional(), eventStore: z.string().min(1).optional() });
const mongoDB = z.object({ server: z.string().min(1).optional(), database: z.string().min(1).optional() });
const schema = z.object({ Cratis: z.object({ Arc: arc.optional(), Chronicle: chronicle.optional(), MongoDB: mongoDB.optional() }).optional() });

/** Select the same environment used for appsettings.{Environment}.json. */
export function configurationEnvironment(env: NodeJS.ProcessEnv): string | undefined {
    return env.DOTNET_ENVIRONMENT ?? env.ASPNETCORE_ENVIRONMENT ?? env.NODE_ENV;
}

/** Configurable, serializable Cratis settings; never includes handlers, credentials supplied as objects, or clients. */
export type CratisConfiguration = z.infer<typeof schema>;

const names: Record<string, string> = {
    cratis: 'Cratis', arc: 'Arc', chronicle: 'Chronicle', mongodb: 'MongoDB', generatedapis: 'generatedApis',
    connectionstring: 'connectionString', eventstore: 'eventStore', server: 'server', database: 'database',
    development: 'development', exposeexceptiondetails: 'exposeExceptionDetails', correlationid: 'correlationId',
    introspection: 'introspection', enabled: 'enabled', switching: 'switching', allowtenantswitching: 'allowTenantSwitching',
    allowrehearsalswitching: 'allowRehearsalSwitching', rehearsalroles: 'rehearsalRoles', overridepermission: 'overridePermission',
    overrideroles: 'overrideRoles', requireauthentication: 'requireAuthentication', roles: 'roles',
    forwardedidentity: 'forwardedIdentity', audience: 'audience', keys: 'keys', keyid: 'keyId', secretbase64: 'secretBase64',
    onbehalfof: 'onBehalfOf', issuer: 'issuer', service: 'service', clockskewseconds: 'clockSkewSeconds', signingkeys: 'signingKeys',
    publickeypem: 'publicKeyPem', clientcertificate: 'clientCertificate', trustedcertificateauthoritiespath: 'trustedCertificateAuthoritiesPath',
    alloweddnsnames: 'allowedDnsNames', reloadintervalseconds: 'reloadIntervalSeconds', v2: 'v2', realmissuer: 'realmIssuer',
    noncestore: 'nonceStore',
    tenancy: 'tenancy', query: 'query', hosting: 'hosting', httpheader: 'httpHeader',
    resolvertype: 'resolverType', basedomain: 'baseDomain', queryparameter: 'queryParameter', claimtype: 'claimType',
    fixedtenantid: 'fixedTenantId', developmenttenantid: 'fixedTenantId', required: 'required',
    membershipclaim: 'membershipClaim', routeprefix: 'routePrefix', segmentstoskipforroute: 'segmentsToSkipForRoute',
    includecommandnameinroute: 'includeCommandNameInRoute', includequerynameinroute: 'includeQueryNameInRoute',
    enablequeryhttpmethod: 'enableQueryHttpMethod', openapiversion: 'openApiVersion',
    applicationurl: 'applicationUrl', maxbodybytes: 'maxBodyBytes', keepaliveinterval: 'keepAliveIntervalMs',
    enableobservablehealth: 'enableObservableHealth', singlerequestsubscribe: 'singleRequestSubscribe',
    maxobservablesubscriptions: 'maxObservableSubscriptions',
    maxobservablesubscriptionspercaller: 'maxObservableSubscriptionsPerCaller',
    maxobservablehubconnections: 'maxObservableHubConnections',
    maxobservablehubconnectionspercaller: 'maxObservableHubConnectionsPerCaller',
    maxobservablehubsubscriptionsperconnection: 'maxObservableHubSubscriptionsPerConnection',
    maxobservableinboundframes: 'maxObservableInboundFrames', maxobservableoutboundframes: 'maxObservableOutboundFrames',
    maxobservablependingemissions: 'maxObservablePendingEmissions',
    maxobservableinboundframebytes: 'maxObservableInboundFrameBytes',
    maxobservableoutboundframebytes: 'maxObservableOutboundFrameBytes',
    maxobservabletombstones: 'maxObservableTombstones',
    observablehandshaketimeoutms: 'observableHandshakeTimeoutMs',
    observableshutdowntimeoutms: 'observableShutdownTimeoutMs'
};
type Section = Record<string, unknown>;
function isSection(value: unknown): value is Section { return !!value && typeof value === 'object' && !Array.isArray(value); }
function normalize(value: unknown): unknown {
    if (Array.isArray(value)) return value.map(normalize);
    if (!isSection(value)) return value;
    const result: Section = {};
    for (const [key, item] of Object.entries(value)) {
        const name = names[key.toLowerCase()] ?? key;
        if (Object.hasOwn(result, name)) throw new Error(`Duplicate configuration key: ${name}`);
        result[name] = name === 'resolverType' && typeof item === 'string' ? item.toLowerCase() : normalize(item);
    }
    return result;
}
function merge(target: Section, source: Section): void {
    for (const [key, value] of Object.entries(source)) {
        if (isSection(value) && isSection(target[key])) merge(target[key], value);
        else target[key] = value;
    }
}
type UnknownKeyLogger = (error: unknown, correlationId: string) => void;
function reportUnknownKeys(section: Section, allowed: readonly string[], path: string, logger: UnknownKeyLogger): void {
    for (const key of Object.keys(section)) if (!allowed.includes(key)) logger(new Error(`Unknown Cratis configuration key: ${path}:${key}`), '');
}
function reportUnknownChildKeys(parent: Section, children: Record<string, { shape: object }>, path: string, logger: UnknownKeyLogger): void {
    for (const [nested, childSchema] of Object.entries(children)) {
        const child = parent[nested];
        if (isSection(child)) reportUnknownKeys(child, Object.keys(childSchema.shape), `${path}:${nested}`, logger);
    }
}
function warnUnknownNestedArc(section: Section, logger: UnknownKeyLogger): void {
    reportUnknownChildKeys(section, { correlationId: arc.shape.correlationId.unwrap(), tenancy, generatedApis, query, hosting, introspection, switching,
        forwardedIdentity, onBehalfOf }, 'Cratis:Arc', logger);
    const forwarded = section.forwardedIdentity;
    if (isSection(forwarded)) reportUnknownChildKeys(forwarded, { clientCertificate, v2: forwardedIdentityV2 }, 'Cratis:Arc:forwardedIdentity', logger);
}
function warnUnknown(root: Section, logger?: UnknownKeyLogger): void {
    if (!logger || !isSection(root.Cratis)) return;
    const cratis = root.Cratis;
    const known: readonly [string, readonly string[]][] = [
        ['Arc', Object.keys(arc.shape)],
        ['Chronicle', Object.keys(chronicle.shape)], ['MongoDB', Object.keys(mongoDB.shape)]
    ];
    for (const [name, keys] of known) {
        const section = cratis[name];
        if (!isSection(section)) continue;
        reportUnknownKeys(section, keys, `Cratis:${name}`, logger);
        if (name === 'Arc') warnUnknownNestedArc(section, logger);
    }
}
function readSettingsSource(file: string): string | undefined {
    try { return readFileSync(file, 'utf8'); }
    catch (error) {
        if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined;
        throw error;
    }
}
type ParsedSettings = { readonly valid: true; readonly value: unknown } | { readonly valid: false; readonly position: string | undefined };
function tryParseSettings(source: string): ParsedSettings {
    try { return { valid: true, value: JSON.parse(source) as unknown }; }
    catch (error) { return { valid: false, position: /position (\d+)/.exec((error as Error).message)?.[1] }; }
}
function parseSettings(source: string, file: string): unknown {
    const parsed = tryParseSettings(source);
    if (!parsed.valid) throw new Error(`Invalid JSON configuration in ${file}${parsed.position ? ` at position ${parsed.position}` : ''}`);
    return parsed.value;
}
function boundSections(cratis: Section): Section {
    return Object.fromEntries(Object.entries(cratis).filter(([key]) =>
        ['arc', 'chronicle', 'mongodb'].includes(key.toLowerCase())));
}
function readSettings(file: string): Section {
    const source = readSettingsSource(file);
    if (source === undefined) return {};
    const raw = parseSettings(source, file);
    if (!isSection(raw)) throw new Error(`Cratis configuration in ${file} must be an object`);
    // Other applications' settings may contain duplicate or incompatible keys: do not bind them.
    const roots = Object.entries(raw).filter(([key]) => key.toLowerCase() === 'cratis');
    if (roots.length > 1) throw new Error('Duplicate configuration key: Cratis');
    const cratis = roots[0]?.[1];
    if (cratis === undefined) return {};
    if (!isSection(cratis)) return { Cratis: cratis };
    return normalize({ Cratis: boundSections(cratis) }) as Section;
}
function ensureSection(root: Section, path: readonly string[]): Section {
    let current = root;
    for (const part of path) {
        if (!current[part]) current[part] = {};
        current = current[part] as Section;
    }
    return current;
}
function readEnvironmentOverrides(env: NodeJS.ProcessEnv): Section {
    const overrides: Section = {};
    for (const [key, value] of Object.entries(env)) {
        if (!/^cratis__/i.test(key) || value === undefined) continue;
        const parts = key.split('__').map(part => names[part.toLowerCase()] ?? part);
        const current = ensureSection(overrides, parts.slice(0, -1));
        const field = parts.at(-1)!;
        current[field] = field === 'resolverType' ? value.toLowerCase() : value;
    }
    return overrides;
}
function readEnvironmentSettings(path: string, env: NodeJS.ProcessEnv): Section | undefined {
    const environment = configurationEnvironment(env);
    if (environment && !/[/\\]/.test(environment)) return readSettings(join(dirname(path), `appsettings.${environment}.json`));
    return undefined;
}
function describeIssue(issue: z.core.$ZodIssue): string {
    return [...issue.path, issue.message === 'Invalid input' ? 'invalid value' : issue.message].join('.');
}
/** Read appsettings.json, its environment variant and double-underscore environment overrides (Node only). */
export function loadConfiguration(file: string | URL = 'appsettings.json', env: NodeJS.ProcessEnv = process.env,
    logger?: (error: unknown, correlationId: string) => void): CratisConfiguration {
    const path = file instanceof URL ? fileURLToPath(file) : file;
    const merged = readSettings(path);
    const environmentSettings = readEnvironmentSettings(path, env);
    if (environmentSettings) merge(merged, environmentSettings);
    merge(merged, readEnvironmentOverrides(env));
    warnUnknown(merged, logger);
    // Zod reports paths, never configuration values (which may contain credentials).
    const result = schema.safeParse(merged);
    if (!result.success) throw new Error(`Invalid Cratis configuration: ${result.error.issues.map(describeIssue).join('; ')}`);
    return result.data;
}
