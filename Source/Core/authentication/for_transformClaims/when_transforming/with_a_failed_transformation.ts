// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import { beforeEach, describe, it, should } from 'vitest';
import sinon from 'sinon';
import type { Principal } from '../../../identity/Principal.js';
import { transformationFailed, transformed } from '../../ClaimsTransformation.js';
import { transformClaims } from '../../transformClaims.js';
import { authenticated, request } from '../given/a_caller.js';

should();

describe('when transforming and a transformation cannot complete the principal', () => {
    let result: { principal?: Principal; failed: boolean };
    const later = sinon.spy((principal: Principal) => transformed(principal));
    beforeEach(async () => {
        later.resetHistory();
        result = await transformClaims(authenticated, request, { claimsTransformations: [() => transformationFailed('directory unavailable'), later] });
    });

    it('should fail the request', () => result.failed.should.equal(true));
    it('should not continue with a principal', () => (result.principal === undefined).should.equal(true));
    it('should not run the transformations after it', () => later.called.should.equal(false));
});
