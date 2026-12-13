// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import { randomBytes } from 'node:crypto';
import { z } from 'zod';
import { ArcServer } from '@cratis/arc.core';
import { envelope, identity, vectorKey } from '../../Core/authentication/forwardedIdentity/for_signedForwardedIdentity/given/a_forwarding_ingress.js';
import { hosts, socket, startHost } from './given/a_real_identity_host.js';

for (const host of hosts) {
    describe(`when ${host} verifies a signed forwarded identity`, () => {
        let proven: { status: number; body: string };
        let tampered: number;
        let alongV1: { status: number; body: string };
        beforeEach(async () => {
            const server = new ArcServer({ environmentName: 'Production', rehearsals: [{ name: 'Staging' }], audit: { record: () => undefined },
                forwardedIdentity: { enabled: true, audience: 'arc-test', keys: [{ keyId: 'k1', secretBase64: vectorKey.toString('base64') }] },
                identityDetails: { schema: z.object({}), provide: () => ({}) } });
            const listener = await startHost(host, server);
            const timestamp = Math.floor(Date.now() / 1000);
            const v3 = identity({ 'x-cratis-rehearsal': 'Staging' });
            const signed = (headers: Record<string, string>, version: 'v1' | 'v3') => ({ ...headers,
                'x-cratis-forwarded-identity-signature': envelope({ version, timestamp, nonce: randomBytes(32).toString('base64url'), method: 'GET', target: '/.cratis/me', headers }) });
            try {
                proven = await socket(listener.port, false, '/.cratis/me', signed(v3, 'v3'));
                tampered = (await socket(listener.port, false, '/.cratis/me', { ...signed(v3, 'v3'), 'x-ms-client-principal-name': 'mallory' })).status;
                alongV1 = await socket(listener.port, false, '/.cratis/me', { ...signed(identity(), 'v1'), 'x-cratis-rehearsal': 'Staging' });
            } finally { await listener.close(); }
        });
        it('should run a request in the rehearsal its v3 proof covers', () => {
            proven.status.should.equal(200);
            (JSON.parse(proven.body) as { rehearsal: string }).rehearsal.should.equal('Staging');
        });
        it('should not authenticate a credential changed after signing', () => tampered.should.equal(401));
        it('should refuse a rehearsal riding along a v1 proof with 403', () => alongV1.status.should.equal(403));
        it('should tell that the rehearsal is not proven', () => JSON.parse(alongV1.body).should.deep.equal({ refusal: 'not-proven' }));
    });
}
