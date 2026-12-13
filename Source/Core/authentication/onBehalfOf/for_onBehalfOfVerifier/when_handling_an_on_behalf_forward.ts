// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import { AuthenticationStatus } from '../../AuthenticationStatus.js';
import type { AuthenticationResult } from '../../AuthenticationResult.js';
import { microsoftIdentityPlatform } from '../../microsoftIdentityPlatform.js';
import { actorPrincipal, claimsFor, forwardHeaders, forwardRequest, now, options, principalOf, signed } from './given/an_authproxy_signer.js';

const handler = (overrides = {}) => microsoftIdentityPlatform({ onBehalfOf: options(overrides), now: () => now });
const status = async (request: Request, authenticate = handler()) => (await authenticate(request)).status;

describe('when handling an on-behalf forward', () => {
    let accepted: AuthenticationResult;
    beforeEach(async () => { accepted = await handler()(forwardRequest(forwardHeaders(signed(claimsFor())))); });

    it('should authenticate the represented user', () => [accepted.status, principalOf(accepted)?.id].should.deep.equal([AuthenticationStatus.Authenticated, 'user-id']));
    it('should keep the represented user\'s roles for authorization', () => principalOf(accepted)!.roles.should.deep.equal(['customer-admin']));
    it('should attach the actor', () => {
        const actor = principalOf(accepted)!.actor!;
        [actor.id, actor.name, actor.roles].should.deep.equal(['support-person-id', 'support@cratis.io', ['support']]);
    });
});

describe('when handling an on-behalf forward that fails a check', () => {
    const refused = (name: string, request: () => Request, authenticate?: () => ReturnType<typeof handler>) =>
        it(`should not authenticate ${name}`, async () => (await status(request(), authenticate?.())).should.equal(AuthenticationStatus.Failed));
    const claims = (change: Record<string, unknown>) => ({ ...claimsFor(), ...change });

    refused('when on-behalf forwarding is not enabled', () => forwardRequest(forwardHeaders(signed(claimsFor()))), () => microsoftIdentityPlatform());
    refused('without the represented user', () => forwardRequest(new Headers({ 'x-cratis-on-behalf-actor': actorPrincipal(), 'x-cratis-on-behalf-assertion': signed(claimsFor()) })));
    refused('an empty actor', () => forwardRequest(forwardHeaders(signed(claimsFor()), '')));
    refused('a repeated actor header', () => forwardRequest(forwardHeaders(signed(claimsFor()), `${actorPrincipal()}, ${actorPrincipal()}`)));
    refused('without an assertion', () => forwardRequest(forwardHeaders(undefined)));
    refused('a malformed assertion', () => forwardRequest(forwardHeaders('not.a-jws')));
    refused('an assertion not signed with RS256', () => forwardRequest(forwardHeaders(signed(claimsFor(), { alg: 'HS256' }))));
    refused('an assertion with a crit header', () => forwardRequest(forwardHeaders(signed(claimsFor(), { crit: ['exp'] }))));
    refused('an unknown signing key', () => forwardRequest(forwardHeaders(signed(claimsFor(), { kid: 'other' }))));
    refused('an invalid signature', () => forwardRequest(forwardHeaders(`${signed(claimsFor()).slice(0, -4)}AAAA`)));
    refused('the wrong issuer', () => forwardRequest(forwardHeaders(signed(claims({ iss: 'https://evil.example.com' })))));
    refused('the wrong audience', () => forwardRequest(forwardHeaders(signed(claims({ aud: ['https://other.example.com'] })))));
    refused('an assertion without a lifetime', () => forwardRequest(forwardHeaders(signed(claims({ nbf: undefined })))));
    refused('an assertion not yet valid', () => forwardRequest(forwardHeaders(signed(claims({ iat: now + 31, nbf: now + 31, exp: now + 90 })))));
    refused('an expired assertion', () => forwardRequest(forwardHeaders(signed(claims({ iat: now - 120, nbf: now - 120, exp: now - 30 })))));
    refused('an assertion living longer than five minutes', () => forwardRequest(forwardHeaders(signed(claims({ exp: now + 301 })))));
    refused('an assertion for another purpose', () => forwardRequest(forwardHeaders(signed(claims({ purpose: 'login' })))));
    refused('an assertion for another service', () => forwardRequest(forwardHeaders(signed(claims({ svc: 'billing' })))), () => handler({ service: 'portal' }));
    refused('an assertion without a jti', () => forwardRequest(forwardHeaders(signed(claims({ jti: undefined })))));
    refused('an assertion for another represented user', () => forwardRequest(forwardHeaders(signed(claims({ sub: 'someone-else' })))));
    refused('an assertion for another principal header', () => forwardRequest(forwardHeaders(signed(claims({ principal_hash: 'x' })))));
    refused('an assertion for another actor', () => forwardRequest(forwardHeaders(signed(claimsFor()), actorPrincipal('another-actor'))));
    refused('an assertion for another tenant', () => forwardRequest(forwardHeaders(signed(claimsFor()), undefined, { 'x-cratis-tenant-id': 'tenant-7' })));
    refused('an assertion for another method', () => forwardRequest(forwardHeaders(signed(claimsFor())), undefined, 'DELETE'));
    refused('an assertion for another target', () => forwardRequest(forwardHeaders(signed(claimsFor())), '/api/tickets/open'));
    refused('a target that differs only by an encoded slash', () => forwardRequest(forwardHeaders(signed(claims({ htu: '/api/tickets%2Fclose' })))));
    refused('a target holding a full URL', () => forwardRequest(forwardHeaders(signed(claims({ htu: 'https://app.example.com/api/tickets/close' })))));
    refused('an actor that is not a client principal', () => {
        const actor = Buffer.from('{"userId":""}').toString('base64');
        return forwardRequest(forwardHeaders(signed(claimsFor(undefined, actor, '')), actor));
    });
    refused('an actor acting on behalf of itself', () => {
        const actor = actorPrincipal('user-id');
        return forwardRequest(forwardHeaders(signed(claimsFor(undefined, actor, 'user-id')), actor));
    });

    it('should accept a target with a percent-encoded character it decodes to', async () =>
        (await status(forwardRequest(forwardHeaders(signed(claims({ htu: '/api/tickets/%63lose' })))))).should.equal(AuthenticationStatus.Authenticated));
    it('should not authenticate a replayed assertion', async () => {
        const authenticate = handler();
        const assertion = signed(claimsFor());
        const first = await status(forwardRequest(forwardHeaders(assertion)), authenticate);
        const replayed = await status(forwardRequest(forwardHeaders(assertion)), authenticate);
        [first, replayed].should.deep.equal([AuthenticationStatus.Authenticated, AuthenticationStatus.Failed]);
    });
});
