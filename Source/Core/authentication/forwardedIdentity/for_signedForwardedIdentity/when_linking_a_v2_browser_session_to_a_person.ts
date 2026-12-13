// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import { AuthenticationStatus } from '../../AuthenticationStatus.js';
import type { ForwardedIdentityPersonDirectory } from '../v2/ForwardedIdentityPersonDirectory.js';
import { ForwardedIdentityV2Claims } from '../v2/ForwardedIdentityV2Claims.js';
import { a_v2_verifier, base64, browserSession, person, subject, v2Options, v2Request } from './given/a_v2_forwarding_ingress.js';

const plainIssuer = 'http://identity.example.test';
const linkEveryone: ForwardedIdentityPersonDirectory = () => 'anyone';

describe('when linking a v2 browser session to a person', () => {
    let outcomes: Record<string, string>;
    beforeEach(async () => {
        const outcome = async (request: Request, extra: Parameters<typeof v2Options>[0] = {}): Promise<string> => {
            let detail: unknown;
            const result = await a_v2_verifier({ v2: v2Options(extra) }, { report: (_reason, reported) => { detail = reported; } })(request);
            if (result.status !== AuthenticationStatus.Authenticated) return String(detail);
            return `person:${String((result.principal.claims as Record<string, unknown>)[ForwardedIdentityV2Claims.person])}`;
        };
        const spoofing = base64({ identityProvider: 'https://login.example.test', userId: subject, userDetails: 'Test User', userRoles: [],
            claims: [{ typ: ForwardedIdentityV2Claims.person, val: 'someone-else' }] });
        outcomes = {
            linked: await outcome(v2Request()),
            unlinked: await outcome(v2Request(), { personDirectory: () => undefined }),
            blankPerson: await outcome(v2Request(), { personDirectory: () => ' ' }),
            failingDirectory: await outcome(v2Request(), { personDirectory: () => { throw new Error('directory down'); } }),
            noAuthenticationTime: await outcome(v2Request({ headers: browserSession({ 'x-cratis-auth-time': '0' }) })),
            plainIssuer: await outcome(v2Request({ headers: browserSession({ 'x-cratis-issuer': plainIssuer }) }),
                { realmIssuer: plainIssuer, personDirectory: linkEveryone }),
            spoofedClaim: await outcome(v2Request({ headers: browserSession({ 'x-ms-client-principal': spoofing }) }))
        };
    });
    it('should carry the linked person', () => outcomes.linked!.should.equal(`person:${person}`));
    it('should refuse an account that is not linked to a person', () => outcomes.unlinked!.should.equal('missing-required-field'));
    it('should refuse a blank person', () => outcomes.blankPerson!.should.equal('missing-required-field'));
    it('should refuse when the directory fails', () => outcomes.failingDirectory!.should.equal('source-refused'));
    it('should refuse an authentication time that is not positive', () => outcomes.noAuthenticationTime!.should.equal('missing-required-field'));
    it('should refuse an issuer that is not https', () => outcomes.plainIssuer!.should.equal('invalid-account-key'));
    it('should take the person from the directory, never the client principal', () => outcomes.spoofedClaim!.should.equal(`person:${person}`));
});
