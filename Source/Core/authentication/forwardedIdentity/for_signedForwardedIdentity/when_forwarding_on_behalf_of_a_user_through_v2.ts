// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import type { Principal } from '../../../identity/Principal.js';
import { AuthenticationStatus } from '../../AuthenticationStatus.js';
import { onBehalfOfVerifier } from '../../onBehalfOf/verifyOnBehalfForward.js';
import { OnBehalfOfReplayCache } from '../../onBehalfOf/OnBehalfOfReplayCache.js';
import { actorPrincipal, claimsFor, options, signed } from '../../onBehalfOf/for_onBehalfOfVerifier/given/an_authproxy_signer.js';
import { a_v2_verifier, base64, browserSession, nonce, principal, subject, v2Request } from './given/a_v2_forwarding_ingress.js';

// An on-behalf session of the v2 person: the outer ES256 envelope covers the actor, its assertion and the signed actor.
const onBehalfSession = (actorSubject = 'support-person-id', extra: Record<string, string> = {}) => browserSession({
    'x-cratis-credential-kind': 'on-behalf-session', 'x-cratis-act': base64({ iss: 'https://actors.example.test', sub: actorSubject }),
    'x-cratis-grant-id': 'grant-test', 'x-cratis-on-behalf-actor': actorPrincipal(),
    'x-cratis-on-behalf-assertion': signed({ ...claimsFor(principal, actorPrincipal()), sub: subject, tenant: 'tenant-test', htu: '/api/orders' }),
    ...extra
});

describe('when forwarding on behalf of a user through v2', () => {
    let accepted: Principal | undefined;
    let outcomes: Record<string, string>;
    beforeEach(async () => {
        const outcome = async (request: Request, withOnBehalf = true): Promise<string> => {
            let detail: unknown;
            const verify = a_v2_verifier({}, { report: (_reason, reported) => { detail = reported; },
                onBehalfOf: withOnBehalf ? onBehalfOfVerifier(options(), new OnBehalfOfReplayCache()) : undefined });
            const result = await verify(request);
            if (result.status === AuthenticationStatus.Authenticated) accepted = result.principal;
            return result.status === AuthenticationStatus.Failed ? String(detail) : result.status;
        };
        outcomes = {
            forward: await outcome(v2Request({ headers: onBehalfSession(), nonce: nonce(1) })),
            otherSignedActor: await outcome(v2Request({ headers: onBehalfSession('another-actor'), nonce: nonce(2) })),
            notEnabled: await outcome(v2Request({ headers: onBehalfSession(), nonce: nonce(3) }), false),
            withoutForward: await outcome(v2Request({ headers: browserSession({ 'x-cratis-credential-kind': 'on-behalf-session',
                'x-cratis-act': base64({ iss: 'https://actors.example.test', sub: 'support-person-id' }), 'x-cratis-grant-id': 'grant-test' }), nonce: nonce(4) }))
        };
    });
    it('should authenticate the represented user', () => [outcomes.forward, accepted?.id].should.deep.equal([AuthenticationStatus.Authenticated, subject]));
    it('should attach the verified actor', () => accepted!.actor!.id.should.equal('support-person-id'));
    it('should refuse an actor other than the signed one', () => outcomes.otherSignedActor!.should.equal('invalid-actor'));
    it('should refuse the forward when on-behalf forwarding is not enabled', () => outcomes.notEnabled!.should.equal('not-enabled'));
    it('should refuse an on-behalf session without its forward', () => outcomes.withoutForward!.should.equal('unsupported-profile'));
});
