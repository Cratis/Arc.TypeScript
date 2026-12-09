// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import { beforeEach, describe, it, should } from 'vitest';
import type { Principal } from '../../../identity/Principal.js';
import { transformed } from '../../ClaimsTransformation.js';
import { transformClaims } from '../../transformClaims.js';
import { authenticated, caller, request } from '../given/a_caller.js';

should();

describe('when transforming and a transformation returns a principal that is not authenticated', () => {
    let result: { principal?: Principal; failed: boolean };
    beforeEach(async () => {
        result = await transformClaims(authenticated, request, { claimsTransformations: [() => transformed({ ...caller, isAuthenticated: false })] });
    });

    it('should fail the request', () => result.failed.should.equal(true));
});
