// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import { beforeEach, describe, it, should } from 'vitest';
import type { Principal } from '../../../identity/Principal.js';
import { transformed } from '../../ClaimsTransformation.js';
import { transformClaims } from '../../transformClaims.js';
import { authenticated, request } from '../given/a_caller.js';

should();

describe('when transforming with several transformations', () => {
    let result: { principal?: Principal; failed: boolean };
    beforeEach(async () => {
        result = await transformClaims(authenticated, request, {
            claimsTransformations: [
                principal => transformed({ ...principal, claims: { department: 'Engineering' } }),
                principal => transformed({ ...principal, roles: [...principal.roles, `dept:${(principal.claims as Record<string, string>).department}`] })
            ]
        });
    });

    it('should give each the principal the one before returned', () => result.principal!.roles.should.deep.equal(['Viewer', 'dept:Engineering']));
});
