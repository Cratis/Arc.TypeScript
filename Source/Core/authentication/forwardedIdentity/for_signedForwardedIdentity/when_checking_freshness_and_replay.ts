// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import { AuthenticationStatus } from '../../AuthenticationStatus.js';
import { ForwardedIdentityReplayCache } from '../ForwardedIdentityReplayCache.js';
import { a_verifier, envelope, signedRequest, vectorTime } from './given/a_forwarding_ingress.js';

describe('when checking freshness and replay', () => {
    let statuses: Record<string, AuthenticationStatus>;
    beforeEach(async () => {
        const at = async (timestamp: number) => (await a_verifier()(signedRequest({ timestamp }))).status;
        const replays = new ForwardedIdentityReplayCache();
        const verify = a_verifier(vectorTime, replays);
        const forged = envelope().slice(0, -2) + 'AA';
        const poisoning = (await verify(signedRequest({}, { signature: forged }))).status;
        const first = (await verify(signedRequest())).status;
        const repeated = await verify(signedRequest());
        const sameRequest = signedRequest({ nonce: 'AgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgI' });
        await verify(sameRequest);
        statuses = {
            oldestEdge: await at(vectorTime - 60), tooOld: await at(vectorTime - 61),
            newestEdge: await at(vectorTime + 30), tooNew: await at(vectorTime + 31),
            poisoning, first, replayed: repeated.status, authenticatedAgain: (await verify(sameRequest)).status,
            forgotten: (await a_verifier(vectorTime + 61, replays)(signedRequest({ timestamp: vectorTime + 31 }))).status
        };
    });
    it('should accept a timestamp 60 seconds old', () => statuses.oldestEdge!.should.equal(AuthenticationStatus.Authenticated));
    it('should reject a timestamp 61 seconds old', () => statuses.tooOld!.should.equal(AuthenticationStatus.Failed));
    it('should accept a timestamp 30 seconds ahead', () => statuses.newestEdge!.should.equal(AuthenticationStatus.Authenticated));
    it('should reject a timestamp 31 seconds ahead', () => statuses.tooNew!.should.equal(AuthenticationStatus.Failed));
    it('should reject an invalid MAC', () => statuses.poisoning!.should.equal(AuthenticationStatus.Failed));
    it('should not let an invalid MAC poison the nonce', () => statuses.first!.should.equal(AuthenticationStatus.Authenticated));
    it('should reject a nonce on a second request', () => statuses.replayed!.should.equal(AuthenticationStatus.Failed));
    it('should give the same request its first outcome again', () => statuses.authenticatedAgain!.should.equal(AuthenticationStatus.Authenticated));
    it('should accept a nonce again after its lifetime', () => statuses.forgotten!.should.equal(AuthenticationStatus.Authenticated));
});
