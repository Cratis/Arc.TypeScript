// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import { randomBytes } from 'node:crypto';
import { z } from 'zod';
import { ArcServer, TenantResolverType } from '@cratis/arc.core';
import { browserSession, subject, v2Envelope, v2Options } from '../../Core/authentication/forwardedIdentity/for_signedForwardedIdentity/given/a_v2_forwarding_ingress.js';
import { an_authority_bundle } from '../../Core/authentication/forwardedIdentity/hop/for_ForwardedIdentityClientCertificateTrust/given/an_authority_bundle.js';
import { hosts, socket, startHost } from './given/a_real_identity_host.js';

for (const host of hosts) {
    describe(`when ${host} verifies a v2 forwarded identity`, () => {
        let admitted: { status: number; body: string };
        let statuses: Record<string, number>;
        let unproven: { status: number; body: string };
        beforeEach(async () => {
            const bundle = an_authority_bundle();
            const server = new ArcServer({ environmentName: 'Production', rehearsals: [{ name: 'Staging' }], audit: { record: () => undefined },
                tenancy: { sources: [TenantResolverType.Query, TenantResolverType.Header] },
                forwardedIdentity: { enabled: true, clientCertificate: bundle.options, v2: v2Options() },
                identityDetails: { schema: z.object({}), provide: () => ({}) } });
            const listener = await startHost(host, server, { requestClientCertificates: true });
            const proxy = { cert: bundle.certificates.proxy.pem, key: bundle.certificates.proxy.privateKeyPem };
            const stranger = { cert: bundle.certificates.stranger.pem, key: bundle.certificates.stranger.privateKeyPem };
            const timestamp = Math.floor(Date.now() / 1000);
            const signed = (headers: Record<string, string>) => ({ ...headers, 'x-cratis-forwarded-identity-signature':
                v2Envelope({ timestamp, nonce: randomBytes(16).toString('base64url'), method: 'GET', target: '/.cratis/me', headers }) });
            const me = (headers: Record<string, string> | readonly string[], certificate?: typeof proxy, target = '/.cratis/me') =>
                socket(listener.port, true, target, headers, 'GET', undefined, certificate);
            try {
                admitted = await me(signed(browserSession()), proxy);
                // Raw header pairs get no default Host header.
                const repeated = ['host', `127.0.0.1:${listener.port}`, ...Object.entries(signed(browserSession())).flat()];
                statuses = {
                    withoutCertificate: (await me(signed(browserSession()))).status,
                    unexpectedPeer: (await me(signed(browserSession()), stranger)).status,
                    repeatedHeader: (await me([...repeated, 'x-cratis-tenant-id', 'tenant-test'], proxy)).status,
                    anotherTenant: (await me(signed(browserSession()), proxy, '/.cratis/me?tenantId=other-tenant')).status
                };
                unproven = await me({ ...signed(browserSession()), 'x-cratis-rehearsal': 'Staging' }, proxy);
            } finally {
                await listener.close();
                bundle.remove();
            }
        });
        it('should authenticate the person forwarded by the admitted peer', () => [admitted.status, (JSON.parse(admitted.body) as { id: string }).id]
            .should.deep.equal([200, subject]));
        it('should not authenticate a peer without a client certificate', () => statuses.withoutCertificate!.should.equal(401));
        it('should not authenticate a peer with an unexpected name', () => statuses.unexpectedPeer!.should.equal(401));
        it('should not authenticate a repeated covered header', () => statuses.repeatedHeader!.should.equal(401));
        it('should refuse a tenant other than the verified one with 401', () => statuses.anotherTenant!.should.equal(401));
        it('should refuse a rehearsal no v3 proof covers with 403', () => [unproven.status, JSON.parse(unproven.body)]
            .should.deep.equal([403, { refusal: 'not-proven' }]));
    });
}
