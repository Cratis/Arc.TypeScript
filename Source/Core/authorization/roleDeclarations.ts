// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import type { Authorization } from './Authorization.js';
import type { Role, RoleDeclaration, RoleOptions, RoleReference } from './Role.js';

const inventory = new Map<string, RoleDeclaration[]>();
const defined = new Map<string, RoleDeclaration[]>();
const declarationsByRequirement = new WeakMap<Authorization, readonly RoleDeclaration[]>();
const namesByRequirement = new WeakMap<Authorization, readonly string[]>();
const carriedReferences = new WeakMap<RoleDeclaration, readonly RoleReference[]>();

function nameOf(reference: RoleReference): string {
    if (typeof reference === 'string') return reference;
    if (typeof reference === 'function') return (reference as unknown as typeof Role).roleName ?? reference.name;
    return reference.name;
}

function same(a: RoleDeclaration, b: RoleDeclaration): boolean {
    return a.description === b.description && a.operatorOnly === b.operatorOnly && a.systemOwner === b.systemOwner &&
        a.carries.length === b.carries.length && a.carries.every((name, index) => name === b.carries[index]);
}

function normalized(name: string, description: string | undefined, carries: readonly RoleReference[] | undefined, operatorOnly: boolean | undefined, systemOwner: boolean | undefined): RoleDeclaration {
    if (!name.trim()) throw new Error('A declared role has a blank name');
    const names = [...new Set((carries ?? []).map(nameOf))].sort();
    if (names.some(carried => !carried.trim())) throw new Error(`The role '${name}' carries a role with a blank name`);
    if (names.includes(name)) throw new Error(`The role '${name}' carries itself`);
    const declaration: RoleDeclaration = Object.freeze({ name, description: description ?? '', carries: Object.freeze(names), operatorOnly: operatorOnly ?? false, systemOwner: systemOwner ?? false });
    // Carried classes and declarations say more than their names; keep them so the manifest can list what they declare.
    const typed = (carries ?? []).filter(carried => typeof carried !== 'string');
    if (typed.length) carriedReferences.set(declaration, typed);
    return declaration;
}

/**
 * Declare a role as a value, for use where a role name is expected.
 *
 * @param name The claim value of the role.
 * @param options What the role is for, what it carries and whether only the operator may assign it.
 * @returns The declaration.
 */
export function defineRole(name: string, options: RoleOptions = {}): RoleDeclaration {
    const declaration = register(normalized(name, options.description, options.carries, options.operatorOnly, options.systemOwner));
    remember(defined, declaration);
    return declaration;
}

/**
 * Declare a role for the organization that owns the solution: surfaced and assignable only in the system owner tenant.
 *
 * @param name The claim value of the role.
 * @param options What the role is for and what it carries.
 * @returns The declaration.
 */
export function defineSystemOwnerRole(name: string, options: Omit<RoleOptions, 'systemOwner'> = {}): RoleDeclaration {
    return defineRole(name, { ...options, systemOwner: true });
}

/** The declaration a role reference stands for; a name stands for a role that says nothing more. */
export function declarationOf(reference: RoleReference): RoleDeclaration {
    if (typeof reference === 'string') return normalized(reference, undefined, undefined, undefined, undefined);
    if (typeof reference === 'function') {
        const role = reference as unknown as typeof Role;
        return normalized(nameOf(reference), role.description, role.carries, role.operatorOnly, role.systemOwner);
    }
    return reference;
}

/** The name of a role reference, the claim value the role is checked by. */
export function roleNameOf(reference: RoleReference): string {
    return nameOf(reference);
}

/** Remember a declaration for the legacy process-wide inventory, without resolving conflicts between servers. */
export function register(declaration: RoleDeclaration): RoleDeclaration {
    remember(inventory, declaration);
    return declaration;
}

function remember(declarations: Map<string, RoleDeclaration[]>, declaration: RoleDeclaration): void {
    const entries = declarations.get(declaration.name) ?? [];
    if (!entries.some(existing => same(existing, declaration))) entries.push(declaration);
    declarations.set(declaration.name, entries);
}

/**
 * The declaration made with `defineRole` or `defineSystemOwnerRole` for a role referenced by name, if any.
 * Roles declared as classes or attached by decorators are not considered, so they stay with the application that uses them.
 *
 * @param name The role name.
 * @returns The declaration, or undefined when no one defined the name.
 * @throws When the process holds definitions of the name that disagree, since the name alone cannot say which applies.
 */
export function definedRole(name: string): RoleDeclaration | undefined {
    const entries = defined.get(name) ?? [];
    if (entries.length > 1)
        throw new Error(`The role '${name}' is referenced by name but defined more than once with different descriptions, carried roles, operator restriction or system owner marker; reference the declaration instead of the name`);
    return entries[0];
}

/** Associate typed declarations, and the roles given only by name, with the authorization requirement that uses them. */
export function attachRoleDeclarations(requirement: Authorization, declarations: readonly RoleDeclaration[], names: readonly string[] = []): Authorization {
    if (declarations.length) declarationsByRequirement.set(requirement, declarations.map(register));
    namesByRequirement.set(requirement, names);
    return requirement;
}

/** The roles a requirement gives only by name; all of its roles when it was not declared with `roles`. */
export function roleNamesFor(requirement: Authorization): readonly string[] {
    return namesByRequirement.get(requirement) ?? requirement.roles ?? [];
}

export function roleDeclarationsFor(requirement: Authorization): readonly RoleDeclaration[] {
    return declarationsByRequirement.get(requirement) ?? [];
}

/** Add a role, and the roles it carries as classes or declarations, to this manifest, rejecting conflicting declarations in the same application. */
export function registerManifestRole(declarations: Map<string, RoleDeclaration>, declaration: RoleDeclaration): void {
    const existing = declarations.get(declaration.name);
    if (existing && !same(existing, declaration))
        throw new Error(`The role '${declaration.name}' is declared more than once with different descriptions, carried roles, operator restriction or system owner marker`);
    declarations.set(declaration.name, existing ?? declaration);
    // A carried role the manifest already holds equally is not walked again, so roles that carry each other end.
    for (const carried of (carriedReferences.get(declaration) ?? []).map(declarationOf)) {
        const listed = declarations.get(carried.name);
        if (!listed || !same(listed, carried)) registerManifestRole(declarations, carried);
    }
}

/**
 * The process-wide inventory of role values and declarations used in decorators, one per name, ordered by name.
 * When applications in the process declare a name differently, the first declaration is listed.
 * @deprecated To read the roles of an application, use its authorization manifest instead.
 */
export function declaredRoles(): readonly RoleDeclaration[] {
    return [...inventory.values()].map(entries => entries[0]!).sort((a, b) => a.name < b.name ? -1 : a.name > b.name ? 1 : 0);
}

/** Forget the process-wide inventory; for tests. */
export function resetDeclaredRoles(): void {
    inventory.clear();
    defined.clear();
}
