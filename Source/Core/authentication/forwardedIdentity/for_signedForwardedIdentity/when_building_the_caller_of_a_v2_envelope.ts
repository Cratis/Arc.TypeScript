// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import { AuthenticationStatus } from '../../AuthenticationStatus.js';
import type { ForwardedBearerVerifier } from '../v2/ForwardedBearerVerifier.js';
import { a_v2_verifier, base64, browserSession, realmIssuer, subject, tokenHash, v2Options, v2Request } from './given/a_v2_forwarding_ingress.js';

const token = 'eyJhbGciOiJFUzI1NiJ9.payload.signature';
const bearer = (headers: Record<string, string>, value = `Bearer ${token}`) =>
    v2Request({ headers: { ...headers, 'x-cratis-forwarded-token-sha256': tokenHash(token) } },
        { headers: [...Object.entries({ ...headers, 'x-cratis-forwarded-token-sha256': tokenHash(token) }), ['authorization', value]] });
const verifier: ForwardedBearerVerifier = (kind, authorization) => authorization === `Bearer ${token}`
    ? { kind, accountKey: { issuer: realmIssuer, subject }, principal: { id: 'from-the-bearer', roles: ['api'], isAuthenticated: true } }
    : undefined;

describe('when building the caller of a v2 envelope', () => {
    let outcomes: Record<string, string>;
    beforeEach(async () => {
        const outcome = async (request: Request, bearerVerifier?: ForwardedBearerVerifier): Promise<string> => {
            let detail: unknown;
            const result = await a_v2_verifier({ v2: v2Options({ bearerVerifier }) }, { report: (_reason, reported) => { detail = reported; } })(request);
            return result.status === AuthenticationStatus.Authenticated ? `principal:${result.principal.id}`
                : result.status === AuthenticationStatus.Failed ? String(detail) : result.status;
        };
        const oauth = browserSession({ 'x-cratis-credential-kind': 'oauth-grant' });
        outcomes = {
            bearer: await outcome(bearer(oauth), verifier),
            bearerWithoutVerifier: await outcome(bearer(oauth)),
            bearerForAnotherAccount: await outcome(bearer(oauth), kind => ({ kind, accountKey: { issuer: realmIssuer, subject: 'someone-else' },
                principal: { id: 'someone-else', roles: [], isAuthenticated: true } })),
            otherScheme: await outcome(bearer(oauth, `Basic ${token}`), verifier),
            oauthWithoutBearer: await outcome(v2Request({ headers: oauth })),
            patWithoutBearer: await outcome(v2Request({ headers: browserSession({ 'x-cratis-credential-kind': 'pat' }) })),
            delegatedBrowser: await outcome(v2Request({ headers: browserSession({ 'x-cratis-act': base64({ iss: 'https://actors.example.test', sub: 'agent-7' }),
                'x-cratis-grant-id': 'grant-test' }) })),
            tenantsDisagree: await outcome(v2Request({ headers: browserSession({ 'tenant-id': 'other-tenant' }) }))
        };
    });
    it('should run as the caller the bearer verifier built', () => outcomes.bearer!.should.equal('principal:from-the-bearer'));
    it('should refuse a bearer when no verifier is configured', () => outcomes.bearerWithoutVerifier!.should.equal('credential'));
    it('should refuse a bearer of another account than the signed one', () => outcomes.bearerForAnotherAccount!.should.equal('credential'));
    it('should refuse another authorization scheme', () => outcomes.otherScheme!.should.equal('credential'));
    it('should not build an OAuth caller without its bearer', () => outcomes.oauthWithoutBearer!.should.equal('unsupported-profile'));
    it('should not build a personal access token caller without its bearer', () => outcomes.patWithoutBearer!.should.equal('credential'));
    it('should not build a delegated browser session', () => outcomes.delegatedBrowser!.should.equal('unsupported-profile'));
    it('should refuse tenant headers that disagree', () => outcomes.tenantsDisagree!.should.equal('tenant-mismatch'));
});
