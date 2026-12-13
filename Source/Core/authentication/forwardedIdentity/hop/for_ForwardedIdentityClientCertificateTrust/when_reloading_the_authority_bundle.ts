// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import { ForwardedIdentityClientCertificateTrust } from '../ForwardedIdentityClientCertificateTrust.js';
import { ForwardedIdentityHopAdmission } from '../ForwardedIdentityHopAdmission.js';
import { an_authority_bundle } from './given/an_authority_bundle.js';

describe('when reloading the authority bundle', () => {
    let admissions: Record<string, ForwardedIdentityHopAdmission>;
    let reports: string[];
    beforeEach(() => {
        const bundle = an_authority_bundle();
        try {
            const { certificates, options, path, write } = bundle;
            let now = Date.now();
            reports = [];
            const trust = new ForwardedIdentityClientCertificateTrust(path, () => now, message => reports.push(message));
            const admit = () => trust.admit(certificates.foreign.certificate, options);
            const before = admit();
            write(certificates.otherAuthority.pem);
            const withinInterval = admit();
            now += 60_000;
            const afterInterval = admit();
            write('not a certificate');
            now += 60_000;
            const invalid = admit();
            admissions = { before, withinInterval, afterInterval, invalid };
        } finally { bundle.remove(); }
    });
    it('should not trust another authority before it is in the bundle', () => admissions.before!.should.equal(ForwardedIdentityHopAdmission.UntrustedCertificate));
    it('should keep the bundle until the interval passes', () => admissions.withinInterval!.should.equal(ForwardedIdentityHopAdmission.UntrustedCertificate));
    it('should trust the replaced bundle after the interval', () => admissions.afterInterval!.should.equal(ForwardedIdentityHopAdmission.Authenticated));
    it('should keep the last good bundle when the file becomes invalid', () => admissions.invalid!.should.equal(ForwardedIdentityHopAdmission.Authenticated));
    it('should report the invalid bundle', () => reports.length.should.equal(1));
});
