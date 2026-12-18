// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import { authorizationRequirements } from './authorizationRequirements.js';
import { declarationOf, definedRole, registerManifestRole, roleDeclarationsFor } from './roleDeclarations.js';
import type { Authorization } from './Authorization.js';
import type { RoleDeclaration, RoleReference } from './Role.js';

/** What one command or query requires. */
export interface AuthorizationManifestOperation {
    /** `Command` or `Query`. */
    readonly kind: 'Command' | 'Query';
    /** The fully qualified name of the operation. */
    readonly name: string;
    /** The roles it names. */
    readonly roles: readonly string[];
    /** The policies it names. */
    readonly policies: readonly string[];
    /** The scopes it requires. */
    readonly scopes: readonly string[];
    /** Whether it allows callers that are not signed in. */
    readonly allowsAnonymous: boolean;
}

/** What `GET /.cratis/authorization` answers, the same shape as Arc on .NET. */
export interface AuthorizationManifest {
    /** The declared roles and every role an operation names, ordered by name. */
    readonly roles: readonly RoleDeclaration[];
    /** The commands and queries, ordered by kind and name. */
    readonly operations: readonly AuthorizationManifestOperation[];
}

/** An operation as the manifest reads it. */
export interface ManifestSource {
    readonly kind: string;
    readonly name: string;
    readonly namespace?: string;
    readonly fullyQualifiedName?: string;
    readonly authorization?: Authorization;
    readonly internal?: boolean;
}

const ordinal = (a: string, b: string): number => a < b ? -1 : a > b ? 1 : 0;
const distinct = (values: Iterable<string>): string[] => [...new Set([...values].filter(value => value.trim()))].sort(ordinal);

function operationOf(source: ManifestSource): AuthorizationManifestOperation {
    const requirements = authorizationRequirements(source.authorization);
    return {
        kind: source.kind === 'command' ? 'Command' : 'Query',
        name: source.fullyQualifiedName ?? `${source.namespace ? source.namespace + '.' : ''}${source.name}`,
        roles: distinct(requirements.flatMap(item => item.roles ?? [])),
        policies: distinct(requirements.flatMap(item => item.policy ? [item.policy] : [])),
        scopes: [],
        allowsAnonymous: requirements.some(item => item.anonymous === true)
    };
}

function namesReferencedAsStrings(requirement: Authorization): string[] {
    const attached = new Set(roleDeclarationsFor(requirement).map(declaration => declaration.name));
    return (requirement.roles ?? []).filter(name => !attached.has(name));
}

const manifests = new WeakMap<object, AuthorizationManifest>();

/** Remember the manifest a server validated at startup, so later declarations elsewhere in the process do not change it. */
export function rememberAuthorizationManifest(server: object, manifest: AuthorizationManifest): AuthorizationManifest {
    manifests.set(server, manifest);
    return manifest;
}

/** The manifest a server validated at startup. */
export function authorizationManifestOf(server: object): AuthorizationManifest | undefined {
    return manifests.get(server);
}

/**
 * Build the authorization manifest.
 *
 * @param operations The commands and queries of the application.
 * @param declared Roles the application declares beside the ones its operations use, as values, classes or names.
 * @returns The manifest.
 */
export function authorizationManifest(operations: readonly ManifestSource[], declared: readonly RoleReference[] = []): AuthorizationManifest {
    const sources = operations.filter(operation => !operation.internal);
    const requirements = sources.flatMap(operation => authorizationRequirements(operation.authorization));
    const roles = new Map<string, RoleDeclaration>();
    const named = declared.filter((reference): reference is string => typeof reference === 'string');
    const typed = declared.filter(reference => typeof reference !== 'string').map(declarationOf);
    for (const declaration of [...typed, ...requirements.flatMap(roleDeclarationsFor)])
        registerManifestRole(roles, declaration);
    // A role referenced by name takes the declaration made for it with `defineRole`, which must agree with any the application attaches.
    for (const name of new Set([...named, ...requirements.flatMap(namesReferencedAsStrings)])) {
        const declaration = definedRole(name);
        if (declaration) registerManifestRole(roles, declaration);
    }
    const listed = sources.map(operationOf)
        .sort((a, b) => ordinal(a.kind, b.kind) || ordinal(a.name, b.name));
    for (const name of [...named, ...listed.flatMap(operation => operation.roles)])
        if (!roles.has(name)) roles.set(name, declarationOf(name));
    return { roles: [...roles.values()].sort((a, b) => ordinal(a.name, b.name)), operations: listed };
}
