// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import { AuthenticationStatus } from '../../AuthenticationStatus.js';
import { a_verifier } from './given/a_forwarding_ingress.js';

describe('when no forwarded credential is sent', () => {
    let status: AuthenticationStatus;
    beforeEach(async () => {
        status = (await a_verifier()(new Request('https://backend.example/api', { headers: { 'x-cratis-rehearsal': 'Staging', authorization: 'Bearer x' } }))).status;
    });
    it('should leave the request to the other authentication handlers', () => status.should.equal(AuthenticationStatus.Anonymous));
});
