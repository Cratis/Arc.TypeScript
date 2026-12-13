// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import type { Principal } from '../../../identity/Principal.js';
import { AuthenticationStatus } from '../../AuthenticationStatus.js';
import { forwardedRehearsalProofOf } from '../ForwardedRehearsalProof.js';
import { a_v2_verifier, browserSession, nonce, subject, v2Request } from './given/a_v2_forwarding_ingress.js';

describe('when verifying a v2 browser session', () => {
    let principal: Principal | undefined;
    let statuses: Record<string, AuthenticationStatus>;
    let proven: boolean;
    beforeEach(async () => {
        const verify = a_v2_verifier();
        const request = v2Request({ headers: browserSession({ 'x-cratis-rehearsal': 'Staging' }) });
        const result = await verify(request);
        principal = 'principal' in result ? result.principal : undefined;
        proven = forwardedRehearsalProofOf(request) !== undefined;
        statuses = {
            first: result.status,
            sameRequest: (await verify(request)).status,
            replayed: (await verify(v2Request({ headers: browserSession({ 'x-cratis-rehearsal': 'Staging' }) }))).status,
            anotherNonce: (await verify(v2Request({ nonce: nonce(1) }))).status
        };
    });
    it('should authenticate the person', () => statuses.first!.should.equal(AuthenticationStatus.Authenticated));
    it('should identify the person by the signed subject', () => principal!.id.should.equal(subject));
    it('should name the person', () => principal!.name!.should.equal('Test User'));
    it('should take the roles of the principal', () => principal!.roles.should.deep.equal(['user']));
    it('should give the same request its first outcome again', () => statuses.sameRequest!.should.equal(AuthenticationStatus.Authenticated));
    it('should refuse the nonce on another request', () => statuses.replayed!.should.equal(AuthenticationStatus.Failed));
    it('should accept another nonce', () => statuses.anotherNonce!.should.equal(AuthenticationStatus.Authenticated));
    it('should never prove a rehearsal', () => proven.should.be.false);
});
