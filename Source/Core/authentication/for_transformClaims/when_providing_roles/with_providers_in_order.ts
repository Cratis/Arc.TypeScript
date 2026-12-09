// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import { beforeEach, describe, it, should } from 'vitest';
import type { Principal } from '../../../identity/Principal.js';
import { transformed } from '../../ClaimsTransformation.js';
import { rolesProvided } from '../../RolesProvider.js';
import { transformClaims } from '../../transformClaims.js';
import { authenticated, request } from '../given/a_caller.js';

should();

describe('when providing roles with several providers and a transformation', () => {
    let result: { principal?: Principal; failed: boolean };
    const seen: string[][] = [];
    beforeEach(async () => {
        seen.length = 0;
        result = await transformClaims(authenticated, request, {
            claimsTransformations: [principal => transformed({ ...principal, roles: [...principal.roles, 'FromTransformation'] })],
            rolesProviders: [
                principal => { seen.push([...principal.roles]); return rolesProvided(['Editor']); },
                principal => { seen.push([...principal.roles]); return rolesProvided(principal.roles.includes('Editor') ? ['Admin'] : []); }
            ]
        });
    });

    it('should run the providers after the transformations', () => seen[0]!.should.deep.equal(['Viewer', 'FromTransformation']));
    it('should give each provider the roles the ones before added', () => seen[1]!.should.deep.equal(['Viewer', 'FromTransformation', 'Editor']));
    it('should end with every role', () => result.principal!.roles.should.deep.equal(['Viewer', 'FromTransformation', 'Editor', 'Admin']));
});
