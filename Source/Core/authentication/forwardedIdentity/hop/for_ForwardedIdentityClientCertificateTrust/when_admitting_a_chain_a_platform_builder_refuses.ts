// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import { testCertificate, type TestCertificate } from '../../../../given/testCertificates.js';
import { ForwardedIdentityClientCertificateTrust } from '../ForwardedIdentityClientCertificateTrust.js';
import { ForwardedIdentityHopAdmission } from '../ForwardedIdentityHopAdmission.js';
import { an_authority_bundle } from './given/an_authority_bundle.js';

// Arc on .NET builds the chain with the platform's X509Chain, which enforces these constraints; admission refuses them too.
describe('when admitting a chain a platform builder refuses', () => {
    let admissions: Record<string, ForwardedIdentityHopAdmission>;
    beforeEach(() => {
        const bundle = an_authority_bundle();
        try {
            const root = bundle.certificates.authority;
            const lastAuthority = testCertificate({ commonName: 'Arc test last authority', authority: true, issuer: root, pathLength: 0 });
            const beyondPathLength = testCertificate({ commonName: 'Arc test authority beyond its path length', authority: true, issuer: lastAuthority });
            const constrained = testCertificate({ commonName: 'Arc test constrained authority', authority: true, issuer: root, criticalExtension: '2.5.29.30' });
            bundle.write([root, lastAuthority, beyondPathLength, constrained].map(authority => authority.pem).join(''));
            const leaf = (issuer: TestCertificate, criticalExtension?: string) =>
                testCertificate({ commonName: 'proxy.test', issuer, dnsNames: ['proxy.test'], criticalExtension }).certificate;
            const trust = new ForwardedIdentityClientCertificateTrust(bundle.path);
            admissions = {
                withinPathLength: trust.admit(leaf(lastAuthority), bundle.options),
                beyondPathLength: trust.admit(leaf(beyondPathLength), bundle.options),
                unprocessedCriticalExtension: trust.admit(leaf(root, '1.3.6.1.4.1.55555.1'), bundle.options),
                nameConstraints: trust.admit(leaf(constrained), bundle.options)
            };
        } finally { bundle.remove(); }
    });
    it('should admit a leaf within the path length of its authority', () => admissions.withinPathLength!.should.equal(ForwardedIdentityHopAdmission.Authenticated));
    it('should refuse an authority beyond the path length of its issuer', () => admissions.beyondPathLength!.should.equal(ForwardedIdentityHopAdmission.UntrustedCertificate));
    it('should refuse a critical extension it does not process', () => admissions.unprocessedCriticalExtension!.should.equal(ForwardedIdentityHopAdmission.UntrustedCertificate));
    it('should refuse critical name constraints instead of ignoring them', () => admissions.nameConstraints!.should.equal(ForwardedIdentityHopAdmission.UntrustedCertificate));
});
