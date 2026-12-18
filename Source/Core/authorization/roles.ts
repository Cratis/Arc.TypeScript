// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import { authorizationDecorator } from './authorizationDecorator.js';
import { attachRoleDeclarations, declarationOf, roleNameOf } from './roleDeclarations.js';
import type { RoleDeclaration, RoleReference } from './Role.js';
import type { DualClassDecorator } from '../reflection/DualClassDecorator.js';
import type { SimpleMemberDecorator } from '../reflection/SimpleMemberDecorator.js';

/** Require any role in this declaration and all other stacked declarations; a role is its name, a declared value or a class that extends `Role`. */
export function roles(...references: RoleReference[]): DualClassDecorator & SimpleMemberDecorator {
    if (!references.length) throw new Error('Roles must not be empty');
    const declarations: RoleDeclaration[] = [];
    const named: string[] = [];
    const names = references.map(reference => {
        if (typeof reference === 'string') named.push(reference);
        else declarations.push(declarationOf(reference));
        const name = roleNameOf(reference);
        if (!name.trim()) throw new Error('Roles must not be empty');
        return name;
    });
    return authorizationDecorator(attachRoleDeclarations({ roles: names, authenticated: true }, declarations, named));
}
