// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.

/** What Arc says about a role: its name, what it is for, the roles it carries and who may assign it. */
export interface RoleDeclaration {
    /** The claim value the role is checked by. */
    readonly name: string;
    /** What the role is for; empty when unsaid. */
    readonly description: string;
    /** The names of the roles a holder of this role also holds. */
    readonly carries: readonly string[];
    /** Whether only the operator of the product may assign the role. */
    readonly operatorOnly: boolean;
    /** Whether the role is for the organization that owns the solution: surfaced and assignable only in the system owner tenant. */
    readonly systemOwner: boolean;
}

/** The ways to say what the role of a declaration is. */
export interface RoleOptions {
    /** What the role is for. */
    description?: string;
    /** The roles a holder also holds, as roles or their names. */
    carries?: readonly RoleReference[];
    /** Whether only the operator may assign the role. */
    operatorOnly?: boolean;
    /** Whether the role is for the system owner. Prefer `defineSystemOwnerRole`. */
    systemOwner?: boolean;
}

/**
 * A role declared as a type: extend it, state what it is with static members and use the class where a role name is expected.
 * The name of the role is the name of the class unless `roleName` is set.
 *
 * @example
 * class Maintainer extends Role {
 *     static description = 'Runs the workspace';
 * }
 */
export abstract class Role {
    /** The claim value, when it is not the name of the class. */
    static roleName?: string;
    /** What the role is for. */
    static description?: string;
    /** The roles a holder also holds. */
    static carries?: readonly RoleReference[];
    /** Whether only the operator may assign the role. */
    static operatorOnly?: boolean;
    /**
     * Whether the role is for the organization that owns the solution. It is surfaced and assignable only in the system
     * owner tenant, and a holder there holds it in every tenant they enter. Extend `SystemOwnerRole` to say it.
     */
    static systemOwner?: boolean;
}

/**
 * A role for the organization that owns the solution, such as the staff of the company that runs a service for its customers.
 * Whatever manages role assignments, such as Cratis Identity, surfaces it and lets it be assigned only in the system owner
 * tenant. It grants the role to nobody and is not the same as `operatorOnly`, which says who may assign a role rather than where.
 */
export abstract class SystemOwnerRole extends Role {
    static override systemOwner = true;
}

/** A role as the types accept it: a name, a declaration or a class that extends `Role`. */
export type RoleReference = string | RoleDeclaration | (abstract new () => Role);
