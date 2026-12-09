// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import { beforeEach, describe, it, should } from 'vitest';
import type { Principal } from '../../../identity/Principal.js';
import { transformed } from '../../ClaimsTransformation.js';
import { transformClaims } from '../../transformClaims.js';
import { authenticated, caller, request } from '../given/a_caller.js';

should();

describe('when transforming with a transformation', () => {
    let result: { principal?: Principal; failed: boolean };
    beforeEach(async () => {
        result = await transformClaims(authenticated, request, {
            claimsTransformations: [principal => transformed({ ...principal, claims: { ...(principal.claims as object), department: 'Engineering' } })]
        });
    });

    it('should not fail', () => result.failed.should.equal(false));
    it('should use the principal it returned', () => (result.principal!.claims as Record<string, string>).department!.should.equal('Engineering'));
    it('should keep what the handler established', () => result.principal!.id.should.equal(caller.id));
});
