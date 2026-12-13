// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import { AuthenticationStatus } from '../../AuthenticationStatus.js';
import { forwardedRehearsalProofOf, type ForwardedRehearsalProof } from '../ForwardedRehearsalProof.js';
import { a_verifier, envelope, identity, rehearsal, signedRequest } from './given/a_forwarding_ingress.js';

describe('when carrying rehearsal headers', () => {
    let changedAfterV3: { status: AuthenticationStatus; proof?: ForwardedRehearsalProof };
    let addedAfterV3: AuthenticationStatus;
    let alongV1: { status: AuthenticationStatus; proof?: ForwardedRehearsalProof };
    let productionV3: ForwardedRehearsalProof | undefined;
    beforeEach(async () => {
        const v3 = { version: 'v3' as const, headers: identity(rehearsal) };
        const changed = signedRequest(v3, { headers: identity({ ...rehearsal, 'x-cratis-rehearsal': 'Demo' }) });
        changedAfterV3 = { status: (await a_verifier()(changed)).status, proof: forwardedRehearsalProofOf(changed) };
        addedAfterV3 = (await a_verifier()(signedRequest({ version: 'v3' }, { headers: identity({ 'x-cratis-rehearsal': 'Staging' }) }))).status;
        const riding = signedRequest({}, { headers: identity(rehearsal), signature: envelope() });
        alongV1 = { status: (await a_verifier()(riding)).status, proof: forwardedRehearsalProofOf(riding) };
        const production = signedRequest({ version: 'v3' });
        await a_verifier()(production);
        productionV3 = forwardedRehearsalProofOf(production);
    });
    it('should reject a rehearsal changed after a v3 proof', () => changedAfterV3.status.should.equal(AuthenticationStatus.Failed));
    it('should prove nothing for a rejected v3 proof', () => (changedAfterV3.proof === undefined).should.be.true);
    it('should reject a rehearsal header added after a v3 proof', () => addedAfterV3.should.equal(AuthenticationStatus.Failed));
    it('should authenticate a v1 proof that rehearsal headers ride along', () => alongV1.status.should.equal(AuthenticationStatus.Authenticated));
    it('should prove nothing about rehearsal headers riding along a v1 proof', () => (alongV1.proof === undefined).should.be.true);
    it('should prove production for a v3 proof without rehearsal headers', () => ({ ...productionV3 }).should.deep.equal({
        rehearsal: undefined, overrides: undefined, permission: undefined }));
});
