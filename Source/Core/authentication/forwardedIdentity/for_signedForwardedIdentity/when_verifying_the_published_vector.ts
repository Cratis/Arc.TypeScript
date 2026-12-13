// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import type { AuthenticationResult } from '../../AuthenticationResult.js';
import { AuthenticationStatus } from '../../AuthenticationStatus.js';
import { forwardedRehearsalProofOf } from '../ForwardedRehearsalProof.js';
import { a_verifier, envelope, identity, nonce, signedRequest } from './given/a_forwarding_ingress.js';

// The interoperability vector Arc on .NET publishes in its signed forwarded identity documentation.
describe('when verifying the published v1 interoperability vector', () => {
    let signature: string;
    let nonceB: string;
    let result: AuthenticationResult;
    let request: Request;
    let reordered: AuthenticationResult;
    let otherQuery: AuthenticationResult;
    beforeEach(async () => {
        signature = envelope();
        nonceB = envelope({ nonce: nonce(1) });
        const verify = a_verifier();
        request = signedRequest();
        result = await verify(request);
        const headers = Object.fromEntries(Object.entries(identity()).reverse().map(([name, value]) => [name.toUpperCase(), value]));
        reordered = await verify(signedRequest({ nonce: nonce(1) }, { target: '/base/a%2Fb?x=1', headers }));
        otherQuery = await a_verifier()(signedRequest({}, { target: '/base/a%2fb?x=2' }));
    });
    it('should compute the documented envelope', () =>
        signature.should.equal('v1.k1.1700000000.AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA.jgVyScoemstnZgj25AE70omcBbrUuzl9bIoesbV_BHo'));
    it('should compute the documented envelope for nonce B', () =>
        nonceB.should.equal('v1.k1.1700000000.AQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQE.ql7vBinbDwBTqcRq5op-eA4hyMWHf0LFh5MqPlG6qsI'));
    it('should authenticate subject u, name n and provider aad', () =>
        (result.status === AuthenticationStatus.Authenticated ? { id: result.principal.id, name: result.principal.name,
            provider: (result.principal.claims as Record<string, string>)['urn:cratis:arc:identity:provider'] } : result.status)
            .should.deep.equal({ id: 'u', name: 'n', provider: 'aad' }));
    it('should prove nothing about a rehearsal', () => (forwardedRehearsalProofOf(request) === undefined).should.be.true);
    it('should not depend on header order, header name case or escape case', () => reordered.status.should.equal(AuthenticationStatus.Authenticated));
    it('should not cover the query', () => otherQuery.status.should.equal(AuthenticationStatus.Authenticated));
});
