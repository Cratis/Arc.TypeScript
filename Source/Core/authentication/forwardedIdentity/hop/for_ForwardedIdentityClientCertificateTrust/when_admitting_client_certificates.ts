// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import { ForwardedIdentityClientCertificateTrust } from '../ForwardedIdentityClientCertificateTrust.js';
import { ForwardedIdentityHopAdmission } from '../ForwardedIdentityHopAdmission.js';
import { an_authority_bundle } from './given/an_authority_bundle.js';

describe('when admitting client certificates', () => {
    let admissions: Record<string, ForwardedIdentityHopAdmission>;
    beforeEach(() => {
        const bundle = an_authority_bundle();
        try {
            const { certificates, options, path } = bundle;
            const trust = new ForwardedIdentityClientCertificateTrust(path);
            const expiredAt = Date.parse(certificates.proxy.certificate.validTo) + 1000;
            admissions = {
                proxy: trust.admit(certificates.proxy.certificate, options),
                otherAuthority: trust.admit(certificates.foreign.certificate, options),
                otherName: trust.admit(certificates.stranger.certificate, options),
                wildcardName: trust.admit(certificates.wildcard.certificate, options),
                serverOnly: trust.admit(certificates.serverOnly.certificate, options),
                expired: new ForwardedIdentityClientCertificateTrust(path, () => expiredAt).admit(certificates.proxy.certificate, options),
                wildcardPolicy: trust.admit(certificates.proxy.certificate, { ...options, allowedDnsNames: ['*.test'] })
            };
        } finally { bundle.remove(); }
    });
    it('should admit a certificate the authority issued for an allowed name', () => admissions.proxy!.should.equal(ForwardedIdentityHopAdmission.Authenticated));
    it('should refuse a certificate another authority issued', () => admissions.otherAuthority!.should.equal(ForwardedIdentityHopAdmission.UntrustedCertificate));
    it('should refuse a name that is not allowed', () => admissions.otherName!.should.equal(ForwardedIdentityHopAdmission.UnexpectedIdentity));
    it('should never match a wildcard name in the certificate', () => admissions.wildcardName!.should.equal(ForwardedIdentityHopAdmission.UnexpectedIdentity));
    it('should refuse a certificate not issued for client authentication', () => admissions.serverOnly!.should.equal(ForwardedIdentityHopAdmission.UntrustedCertificate));
    it('should refuse an expired certificate', () => admissions.expired!.should.equal(ForwardedIdentityHopAdmission.UntrustedCertificate));
    it('should refuse a policy with a wildcard', () => admissions.wildcardPolicy!.should.equal(ForwardedIdentityHopAdmission.UntrustedCertificate));
});
