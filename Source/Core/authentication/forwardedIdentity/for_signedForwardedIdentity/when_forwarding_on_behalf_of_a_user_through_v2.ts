// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import { AuthenticationStatus } from '../../AuthenticationStatus.js';
import { onBehalfOfVerifier } from '../../onBehalfOf/verifyOnBehalfForward.js';
import { OnBehalfOfReplayCache } from '../../onBehalfOf/OnBehalfOfReplayCache.js';
import { actorPrincipal, claimsFor, options, signed } from '../../onBehalfOf/for_onBehalfOfVerifier/given/an_authproxy_signer.js';
import { a_v2_verifier, base64, browserSession, nonce, principal, subject, v2Request } from './given/a_v2_forwarding_ingress.js';

// An on-behalf session of the v2 person whose on-behalf forward verifies: Arc on .NET refuses it as an unsupported profile.
const onBehalfSession = browserSession({
    'x-cratis-credential-kind': 'on-behalf-session', 'x-cratis-act': base64({ iss: 'https://actors.example.test', sub: 'support-person-id' }),
    'x-cratis-grant-id': 'grant-test', 'x-cratis-on-behalf-actor': actorPrincipal(),
    'x-cratis-on-behalf-assertion': signed({ ...claimsFor(principal, actorPrincipal()), sub: subject, tenant: 'tenant-test', htu: '/api/orders' })
});

describe('when forwarding on behalf of a user through v2', () => {
    let outcomes: Record<string, string>;
    beforeEach(async () => {
        const outcome = async (request: Request): Promise<string> => {
            let reported = '';
            const verify = a_v2_verifier({}, { report: (reason, detail) => { reported = `${reason}:${String(detail)}`; },
                onBehalfOf: onBehalfOfVerifier(options(), new OnBehalfOfReplayCache()) });
            const result = await verify(request);
            return result.status === AuthenticationStatus.Failed ? reported : result.status;
        };
        outcomes = {
            verifiedForward: await outcome(v2Request({ headers: onBehalfSession, nonce: nonce(1) })),
            withoutForward: await outcome(v2Request({ headers: browserSession({ 'x-cratis-credential-kind': 'on-behalf-session',
                'x-cratis-act': base64({ iss: 'https://actors.example.test', sub: 'support-person-id' }), 'x-cratis-grant-id': 'grant-test' }),
            nonce: nonce(2) }))
        };
    });
    it('should refuse an on-behalf session whose forward verifies as an unsupported profile',
        () => outcomes.verifiedForward!.should.equal('forwarded-identity-v2-rejected:unsupported-profile'));
    it('should refuse an on-behalf session without its forward as an unsupported profile',
        () => outcomes.withoutForward!.should.equal('forwarded-identity-v2-rejected:unsupported-profile'));
});
