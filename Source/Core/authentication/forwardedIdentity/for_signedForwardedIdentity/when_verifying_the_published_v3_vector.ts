// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import type { AuthenticationResult } from '../../AuthenticationResult.js';
import { AuthenticationStatus } from '../../AuthenticationStatus.js';
import { canonicalizeForwardedIdentity } from '../forwardedIdentityCanonicalization.js';
import { parseForwardedIdentityEnvelope } from '../ForwardedIdentityEnvelope.js';
import { forwardedRehearsalProofOf, type ForwardedRehearsalProof } from '../ForwardedRehearsalProof.js';
import { a_verifier, envelope, identity, rehearsal, signedRequest, vectorOverrides, vectorPrincipal } from './given/a_forwarding_ingress.js';

// The v3 vector Arc on .NET publishes: the v1 base request in the rehearsal Staging, with overrides and the permission narrow.
const documented = [
    'Cratis.AuthProxy.ForwardedIdentity.v3', '8:arc-test', '2:k1', '10:1700000000', '43:AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA',
    '4:POST', '11:/base/a%2Fb', '1:6', '41:x-cratis-availability-override-permission', '6:narrow', '31:x-cratis-availability-overrides',
    `22:${vectorOverrides}`, '18:x-cratis-rehearsal', '7:Staging', '21:x-ms-client-principal', `112:${vectorPrincipal}`,
    '24:x-ms-client-principal-id', '1:u', '26:x-ms-client-principal-name', '1:n', ''].join('\n');

describe('when verifying the published v3 vector', () => {
    let signature: string;
    let canonical: string;
    let result: AuthenticationResult;
    let proof: ForwardedRehearsalProof | undefined;
    beforeEach(async () => {
        const signing = { version: 'v3' as const, target: '/base/a%2Fb', headers: identity(rehearsal) };
        signature = envelope(signing);
        const request = signedRequest(signing);
        canonical = new TextDecoder().decode(canonicalizeForwardedIdentity(request, 'arc-test', parseForwardedIdentityEnvelope(signature)!)!.bytes);
        result = await a_verifier()(request);
        proof = forwardedRehearsalProofOf(request);
    });
    it('should build the documented canonical bytes', () => canonical.should.equal(documented));
    it('should compute the documented envelope', () =>
        signature.should.equal('v3.k1.1700000000.AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA.sdCF7UST8_3nrcWko861IZSh0KWPNrCVyD8xTkJRD70'));
    it('should authenticate the caller', () => result.status.should.equal(AuthenticationStatus.Authenticated));
    it('should prove the rehearsal, the overrides and the permission', () =>
        ({ ...proof }).should.deep.equal({ rehearsal: 'Staging', overrides: vectorOverrides, permission: 'narrow' }));
});
