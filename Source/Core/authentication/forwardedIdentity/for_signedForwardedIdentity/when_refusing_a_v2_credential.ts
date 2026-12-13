// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import { AuthenticationStatus } from '../../AuthenticationStatus.js';
import { ForwardedIdentityHopAdmission } from '../hop/ForwardedIdentityHopAdmission.js';
import { envelope as v1Envelope } from './given/a_forwarding_ingress.js';
import { a_v2_verifier, browserSession, v2Request } from './given/a_v2_forwarding_ingress.js';

describe('when refusing a v2 credential', () => {
    let outcomes: Record<string, string>;
    beforeEach(async () => {
        const outcome = async (request: Request): Promise<string> => {
            let detail: unknown;
            const result = await a_v2_verifier({}, { report: (_reason, reported) => { detail = reported; } })(request);
            return result.status === AuthenticationStatus.Failed ? String(detail) : result.status;
        };
        const signed = browserSession();
        outcomes = {
            unadmittedPeer: await outcome(v2Request({}, { hop: ForwardedIdentityHopAdmission.NoClientCertificate })),
            unsigned: await outcome(v2Request({}, { signature: null })),
            version1: await outcome(v2Request({}, { signature: v1Envelope() })),
            repeatedHeader: await outcome(v2Request({}, { headers: [...Object.entries(signed), ['x-cratis-tenant-id', 'tenant-test']] })),
            changedTenant: await outcome(v2Request({}, { headers: Object.entries({ ...signed, 'x-cratis-tenant-id': 'other-tenant' }) })),
            stale: await outcome(v2Request({ timestamp: 1_700_000_000 - 61 })),
            unknownKey: await outcome(v2Request({ keyId: 'k2' })),
            wrongAudience: await outcome(v2Request({ audience: 'other-api' })),
            otherIssuer: await outcome(v2Request({ headers: browserSession({ 'x-cratis-issuer': 'https://other.example.test' }) }))
        };
    });
    it('should refuse a peer that was not admitted', () => outcomes.unadmittedPeer!.should.equal('hop'));
    it('should refuse forwarded identity without a signature', () => outcomes.unsigned!.should.equal('format'));
    it('should refuse a version 1 envelope where only version 2 is accepted', () => outcomes.version1!.should.equal('version'));
    it('should refuse a repeated covered header', () => outcomes.repeatedHeader!.should.equal('headers'));
    it('should refuse a covered header changed after signing', () => outcomes.changedTenant!.should.equal('signature'));
    it('should refuse a stale envelope', () => outcomes.stale!.should.equal('freshness'));
    it('should refuse an unknown key', () => outcomes.unknownKey!.should.equal('key'));
    it('should refuse an envelope signed for another audience', () => outcomes.wrongAudience!.should.equal('signature'));
    it('should refuse a person of another realm', () => outcomes.otherIssuer!.should.equal('metadata'));
});
