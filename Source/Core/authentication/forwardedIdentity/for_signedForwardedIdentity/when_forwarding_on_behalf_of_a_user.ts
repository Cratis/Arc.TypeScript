// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import { AuthenticationStatus } from '../../AuthenticationStatus.js';
import type { AuthenticationResult } from '../../AuthenticationResult.js';
import { onBehalfOfVerifier } from '../../onBehalfOf/verifyOnBehalfForward.js';
import { OnBehalfOfReplayCache } from '../../onBehalfOf/OnBehalfOfReplayCache.js';
import { actorPrincipal, claimsFor, options, principalOf, signed } from '../../onBehalfOf/for_onBehalfOfVerifier/given/an_authproxy_signer.js';
import { ForwardedIdentityReplayCache } from '../ForwardedIdentityReplayCache.js';
import { forwardedRehearsalProofOf, type ForwardedRehearsalProof } from '../ForwardedRehearsalProof.js';
import { signedForwardedIdentity } from '../signedForwardedIdentity.js';
import { identity, nonce, rehearsal, signedRequest, vectorKey, vectorPrincipal, vectorTime } from './given/a_forwarding_ingress.js';

// The published v1 and v3 vector material, with an on-behalf forward of the vector's user 'u' that AuthProxy signs over.
const assertion = (change: Record<string, unknown> = {}) => signed({ ...claimsFor(vectorPrincipal, actorPrincipal()),
    sub: 'u', iat: vectorTime, nbf: vectorTime, exp: vectorTime + 60, htm: 'POST', htu: '/base/a%2Fb', tenant: undefined, ...change });
const onBehalf = (change: Record<string, unknown> = {}) =>
    ({ 'x-cratis-on-behalf-actor': actorPrincipal(), 'x-cratis-on-behalf-assertion': assertion(change) });
const verifier = (withOnBehalf = true) => signedForwardedIdentity({ enabled: true, audience: 'arc-test',
    keys: [{ keyId: 'k1', secretBase64: vectorKey.toString('base64') }] }, { now: () => vectorTime, replays: new ForwardedIdentityReplayCache(),
    onBehalfOf: withOnBehalf ? onBehalfOfVerifier(options(), new OnBehalfOfReplayCache()) : undefined });

describe('when forwarding on behalf of a user', () => {
    let underV3: AuthenticationResult;
    let proof: ForwardedRehearsalProof | undefined;
    let underV1: AuthenticationStatus;
    let notEnabled: AuthenticationStatus;
    let forOtherUser: AuthenticationStatus;
    let actorChanged: AuthenticationStatus;
    beforeEach(async () => {
        const request = signedRequest({ version: 'v3', headers: identity({ ...rehearsal, ...onBehalf() }), nonce: nonce(1) });
        underV3 = await verifier()(request);
        proof = forwardedRehearsalProofOf(request);
        underV1 = (await verifier()(signedRequest({ headers: identity(onBehalf()), nonce: nonce(2) }))).status;
        notEnabled = (await verifier(false)(signedRequest({ headers: identity(onBehalf()), nonce: nonce(3) }))).status;
        forOtherUser = (await verifier()(signedRequest({ headers: identity(onBehalf({ sub: 'someone-else' })), nonce: nonce(4) }))).status;
        // The outer signature covers the actor header: changing it after signing fails before the assertion is read.
        const signedFor = identity(onBehalf());
        actorChanged = (await verifier()(signedRequest({ headers: signedFor, nonce: nonce(5) },
            { headers: { ...signedFor, 'x-cratis-on-behalf-actor': actorPrincipal('another-actor') } }))).status;
    });

    it('should authenticate the represented user', () => [underV3.status, principalOf(underV3)?.id].should.deep.equal([AuthenticationStatus.Authenticated, 'u']));
    it('should attach the actor', () => principalOf(underV3)!.actor!.id.should.equal('support-person-id'));
    it('should pin the rehearsal the v3 proof carries', () => proof!.rehearsal!.should.equal('Staging'));
    it('should verify a forward under a v1 envelope', () => underV1.should.equal(AuthenticationStatus.Authenticated));
    it('should not authenticate a forward when on-behalf forwarding is not enabled', () => notEnabled.should.equal(AuthenticationStatus.Failed));
    it('should not authenticate an assertion for another user', () => forOtherUser.should.equal(AuthenticationStatus.Failed));
    it('should not authenticate an actor changed after signing', () => actorChanged.should.equal(AuthenticationStatus.Failed));
});
