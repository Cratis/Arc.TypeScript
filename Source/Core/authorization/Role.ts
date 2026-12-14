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
}

/** The ways to say what the role of a declaration is. */
export interface RoleOptions {
    /** What the role is for. */
    description?: string;
    /** The roles a holder also holds, as roles or their names. */
    carries?: readonly RoleReference[];
    /** Whether only the operator may assign the role. */
    operatorOnly?: boolean;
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
}

/** A role as the types accept it: a name, a declaration or a class that extends `Role`. */
export type RoleReference = string | RoleDeclaration | (abstract new () => Role);
