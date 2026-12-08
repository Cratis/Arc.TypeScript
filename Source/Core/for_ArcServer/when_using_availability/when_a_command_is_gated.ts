// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import { afterEach, beforeEach, describe, it, should } from 'vitest';
import type { ArcServer } from '../../ArcServer.js';
import { InMemoryAvailability } from '../../availability/sources.js';
import { post, serverWith } from './given/a_server.js';

should();
describe('when a command is gated', () => {
    let server: ArcServer;
    let memory: InMemoryAvailability;
    beforeEach(() => { memory = new InMemoryAvailability(); server = serverWith(memory); });
    afterEach(() => server.dispose());

    it('should refuse it as not available with 403', async () => {
        const response = (await post(server, '/api/fleet/vessels/dock/dock-vessel'))!;
        response.status.should.equal(403);
        const result = await response.json();
        result.isAuthorized.should.equal(false);
        result.authorizationFailureReason.should.equal('NotAvailable');
    });

    it('should run it once the audience is granted', async () => {
        memory.grantToSystem('Plus');
        (await post(server, '/api/fleet/vessels/dock/dock-vessel'))!.status.should.equal(200);
    });

    it('should refuse it as suspended, whatever the gates say', async () => {
        memory.grantToSystem('Plus');
        memory.suspend('Fleet/Vessels');
        const result = await (await post(server, '/api/fleet/vessels/dock/dock-vessel'))!.json();
        result.authorizationFailureReason.should.equal('Suspended');
    });

    it('should gate by the scope of its namespace, through the named block', async () => {
        (await post(server, '/api/fleet/billing/pay/pay-invoice'))!.status.should.equal(403);
        memory.grantToTenant('acme', 'Admin');
        memory.grantToSystem('Admin');
        (await post(server, '/api/fleet/billing/pay/pay-invoice'))!.status.should.equal(200);
    });

    it('should refuse validation of a part that is not available', async () => {
        (await post(server, '/api/fleet/vessels/dock/dock-vessel/validate'))!.status.should.equal(403);
    });

    it('should leave a part with no gate alone', async () => {
        (await server.handle(new Request('http://arc.invalid/api/fleet/open/ping')))!.status.should.equal(200);
    });
});
