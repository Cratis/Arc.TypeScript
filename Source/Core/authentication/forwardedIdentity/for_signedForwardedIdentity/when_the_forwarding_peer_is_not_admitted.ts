// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import { bindRequestTransport } from '../../../http/requestTransport.js';
import { AuthenticationStatus } from '../../AuthenticationStatus.js';
import { microsoftIdentityPlatform } from '../../microsoftIdentityPlatform.js';
import { ForwardedIdentityHopAdmission } from '../hop/ForwardedIdentityHopAdmission.js';
import { a_verifier, nonce, signedRequest } from './given/a_forwarding_ingress.js';

const from = (request: Request, admission: ForwardedIdentityHopAdmission): Request => {
    bindRequestTransport(request, {}, { admit: () => admission, report: () => undefined });
    return request;
};

describe('when the forwarding peer is not admitted', () => {
    let statuses: Record<string, AuthenticationStatus>;
    beforeEach(async () => {
        statuses = {
            signedFromStranger: (await a_verifier()(from(signedRequest({ nonce: nonce(7) }), ForwardedIdentityHopAdmission.UntrustedCertificate))).status,
            signedFromProxy: (await a_verifier()(from(signedRequest({ nonce: nonce(8) }), ForwardedIdentityHopAdmission.Authenticated))).status,
            unsignedFromStranger: (await microsoftIdentityPlatform()(from(signedRequest({}, { signature: null }), ForwardedIdentityHopAdmission.NoClientCertificate))).status
        };
    });
    it('should ignore a signed v1 credential', () => statuses.signedFromStranger!.should.equal(AuthenticationStatus.Anonymous));
    it('should verify a signed v1 credential from the admitted peer', () => statuses.signedFromProxy!.should.equal(AuthenticationStatus.Authenticated));
    it('should ignore unsigned identity headers', () => statuses.unsignedFromStranger!.should.equal(AuthenticationStatus.Anonymous));
});
