// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import { beforeEach, describe, it, should } from 'vitest';
import type { Principal } from '../../../identity/Principal.js';
import { rolesProvided } from '../../RolesProvider.js';
import { transformClaims } from '../../transformClaims.js';
import { authenticated, request } from '../given/a_caller.js';

should();

describe('when providing roles', () => {
    let result: { principal?: Principal; failed: boolean };
    beforeEach(async () => {
        result = await transformClaims(authenticated, request, { rolesProviders: [() => rolesProvided(['Editor', 'Viewer'])] });
    });

    it('should add the roles to those the credential carried', () => result.principal!.roles.should.deep.equal(['Viewer', 'Editor']));
    it('should not add a role twice', () => result.principal!.roles.filter(role => role === 'Viewer').length.should.equal(1));
    it('should keep the claims', () => (result.principal!.claims as Record<string, string>).tenant!.should.equal('north'));
});
