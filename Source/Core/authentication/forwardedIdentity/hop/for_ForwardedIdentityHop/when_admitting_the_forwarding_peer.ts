// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import { ForwardedIdentityHop } from '../ForwardedIdentityHop.js';
import { ForwardedIdentityHopAdmission } from '../ForwardedIdentityHopAdmission.js';
import { an_authority_bundle } from '../for_ForwardedIdentityClientCertificateTrust/given/an_authority_bundle.js';

describe('when admitting the forwarding peer', () => {
    let admissions: Record<string, ForwardedIdentityHopAdmission>;
    let warnings: string[];
    beforeEach(() => {
        const bundle = an_authority_bundle();
        try {
            warnings = [];
            const hop = new ForwardedIdentityHop(bundle.options, message => warnings.push(message));
            hop.validate();
            const noCertificate = hop.admit({ clientCertificate: null });
            hop.report(noCertificate, {});
            hop.report(noCertificate, {});
            admissions = {
                notRequired: new ForwardedIdentityHop(undefined).admit({ clientCertificate: null }),
                admitted: hop.admit({ clientCertificate: bundle.certificates.proxy.certificate }),
                noTransport: hop.admit({}),
                noCertificate
            };
        } finally { bundle.remove(); }
    });
    it('should need no admission when none is required', () => admissions.notRequired!.should.equal(ForwardedIdentityHopAdmission.NotRequired));
    it('should admit the proxy certificate', () => admissions.admitted!.should.equal(ForwardedIdentityHopAdmission.Authenticated));
    it('should refuse a host that cannot read its transport', () => admissions.noTransport!.should.equal(ForwardedIdentityHopAdmission.NoTransportCertificate));
    it('should refuse a connection without a client certificate', () => admissions.noCertificate!.should.equal(ForwardedIdentityHopAdmission.NoClientCertificate));
    it('should warn once a minute per reason', () => warnings.length.should.equal(1));
});
