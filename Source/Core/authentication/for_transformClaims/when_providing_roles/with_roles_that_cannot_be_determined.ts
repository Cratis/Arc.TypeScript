// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import { beforeEach, describe, it, should } from 'vitest';
import type { Principal } from '../../../identity/Principal.js';
import { rolesFailed } from '../../RolesProvider.js';
import { transformClaims } from '../../transformClaims.js';
import { authenticated, request } from '../given/a_caller.js';

should();

describe('when providing roles and the roles cannot be determined', () => {
    let result: { principal?: Principal; failed: boolean };
    beforeEach(async () => {
        result = await transformClaims(authenticated, request, { rolesProviders: [() => rolesFailed('access unavailable')] });
    });

    it('should fail the request rather than continue with fewer roles', () => result.failed.should.equal(true));
    it('should not continue with a principal', () => (result.principal === undefined).should.equal(true));
});
