// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import { beforeEach, describe, it, should } from 'vitest';
import sinon from 'sinon';
import type { Principal } from '../../../identity/Principal.js';
import { transformed } from '../../ClaimsTransformation.js';
import { rolesProvided } from '../../RolesProvider.js';
import { transformClaims } from '../../transformClaims.js';
import { request } from '../given/a_caller.js';

should();

describe('when transforming for an anonymous caller', () => {
    let result: { principal?: Principal; failed: boolean };
    const transformation = sinon.spy((principal: Principal) => transformed(principal));
    const provider = sinon.spy(() => rolesProvided(['Admin']));
    beforeEach(async () => {
        transformation.resetHistory();
        provider.resetHistory();
        result = await transformClaims({ failed: false }, request, { claimsTransformations: [transformation], rolesProviders: [provider] });
    });

    it('should stay anonymous', () => (result.principal === undefined && result.failed === false).should.equal(true));
    it('should not run a transformation', () => transformation.called.should.equal(false));
    it('should not ask a roles provider', () => provider.called.should.equal(false));
});
