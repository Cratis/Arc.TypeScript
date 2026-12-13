// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import { randomBytes } from 'node:crypto';
import { z } from 'zod';
import { ArcServer, microsoftIdentityPlatform } from '@cratis/arc.core';
import { envelope, identity, vectorKey, vectorPrincipal } from '../../Core/authentication/forwardedIdentity/for_signedForwardedIdentity/given/a_forwarding_ingress.js';
import { actorPrincipal, claimsFor, options, signed } from '../../Core/authentication/onBehalfOf/for_onBehalfOfVerifier/given/an_authproxy_signer.js';
import { hosts, socket, startHost } from './given/a_real_identity_host.js';

const onBehalf = (timestamp: number, change: Record<string, unknown> = {}) => ({ 'x-cratis-on-behalf-actor': actorPrincipal(),
    'x-cratis-on-behalf-assertion': signed({ ...claimsFor(vectorPrincipal, actorPrincipal()), sub: 'u', tenant: undefined,
        iat: timestamp, nbf: timestamp, exp: timestamp + 60, htm: 'GET', htu: '/.cratis/me', ...change }) });
const rehearsal = <T extends object>(body: string) => JSON.parse(body) as T;

for (const host of hosts) {
    describe(`when ${host} verifies a signed on-behalf forward`, () => {
        let pinned: { status: number; body: string };
        let forged: number;
        beforeEach(async () => {
            const server = new ArcServer({ environmentName: 'Production', rehearsals: [{ name: 'Staging' }], audit: { record: () => undefined },
                forwardedIdentity: { enabled: true, audience: 'arc-test', keys: [{ keyId: 'k1', secretBase64: vectorKey.toString('base64') }] },
                onBehalfOf: options(), identityDetails: { schema: z.object({}), provide: () => ({}) } });
            const listener = await startHost(host, server);
            const timestamp = Math.floor(Date.now() / 1000);
            const sign = (headers: Record<string, string>) => ({ ...headers, 'x-cratis-forwarded-identity-signature':
                envelope({ version: 'v3', timestamp, nonce: randomBytes(32).toString('base64url'), method: 'GET', target: '/.cratis/me', headers }) });
            try {
                pinned = await socket(listener.port, false, '/.cratis/me', sign(identity({ 'x-cratis-rehearsal': 'Staging', ...onBehalf(timestamp) })));
                forged = (await socket(listener.port, false, '/.cratis/me', sign(identity(onBehalf(timestamp, { sub: 'someone-else' }))))).status;
            } finally { await listener.close(); }
        });
        it('should run the session in the rehearsal AuthProxy pinned', () => {
            pinned.status.should.equal(200);
            rehearsal<{ rehearsal: string }>(pinned.body).rehearsal.should.equal('Staging');
        });
        it('should not authenticate an assertion for another user', () => forged.should.equal(401));
    });

    describe(`when ${host} serves an on-behalf session asking for a rehearsal itself`, () => {
        let byTheUser: number;
        let onBehalfOfTheUser: { status: number; body: string };
        beforeEach(async () => {
            // The user may select Staging; an actor on the user's behalf may not select it for them.
            const server = new ArcServer({ environmentName: 'Production', rehearsals: [{ name: 'Staging', authorize: 'Everyone' }],
                authorizationPolicies: { Everyone: () => true }, switching: { allowRehearsalSwitching: true }, audit: { record: () => undefined },
                authentication: [microsoftIdentityPlatform({ onBehalfOf: options() })], identityDetails: { schema: z.object({}), provide: () => ({}) } });
            const listener = await startHost(host, server);
            const timestamp = Math.floor(Date.now() / 1000);
            try {
                byTheUser = (await socket(listener.port, false, '/.cratis/me', identity({ 'x-cratis-rehearsal': 'Staging' }))).status;
                onBehalfOfTheUser = await socket(listener.port, false, '/.cratis/me', identity({ 'x-cratis-rehearsal': 'Staging', ...onBehalf(timestamp) }));
            } finally { await listener.close(); }
        });
        it('should let the user select it', () => byTheUser.should.equal(200));
        it('should refuse it for the on-behalf session with 403', () => onBehalfOfTheUser.status.should.equal(403));
        it('should tell that the rehearsal is not proven', () => JSON.parse(onBehalfOfTheUser.body).should.deep.equal({ refusal: 'not-proven' }));
    });
}
