// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import { afterEach, beforeEach, describe, it, should } from 'vitest';
import type { ArcServer } from '../../ArcServer.js';
import { renderAvailabilityTree } from '../../availability/tree.js';
import { InMemoryAvailability } from '../../availability/sources.js';
import { serverWith } from './given/a_server.js';

should();
describe('when asking what is available', () => {
    let server: ArcServer;
    let memory: InMemoryAvailability;
    const ask = async (query = ''): Promise<{ unavailable: { name: string; reason: string; module: string; feature: string; slice: string }[] }> => {
        const response = (await server.handle(new Request(`http://arc.invalid/.cratis/availability${query}`)))!;
        response.status.should.equal(200);
        return (await response.json()).data;
    };
    beforeEach(() => { memory = new InMemoryAvailability(); server = serverWith(memory); });
    afterEach(() => server.dispose());

    it('should list what is not available, with where it belongs and why', async () => {
        const { unavailable } = await ask();
        unavailable.map(_ => _.name).should.deep.equal(['Fleet.Billing.Pay.PayInvoice', 'Fleet.Vessels.Dock.DockVessel']);
        unavailable[1]!.should.deep.equal({ name: 'Fleet.Vessels.Dock.DockVessel', module: 'Fleet', feature: 'Vessels', slice: 'Dock', reason: 'NotAvailable' });
    });

    it('should list nothing once the audience is held', async () => {
        memory.grantToSystem('Plus');
        (await ask()).unavailable.should.deep.equal([]);
    });

    it('should say suspended for a suspended part', async () => {
        memory.grantToSystem('Plus');
        memory.suspend('Fleet/Billing');
        (await ask()).unavailable.map(_ => `${_.name}:${_.reason}`).should.deep.equal(['Fleet.Billing.Pay.PayInvoice:Suspended']);
    });

    it('should answer for one part when asked about it', async () => {
        (await ask('?part=Fleet.Vessels.Dock.DockVessel')).unavailable.map(_ => _.name).should.deep.equal(['Fleet.Vessels.Dock.DockVessel']);
    });

    it('should refuse arguments that are not a JSON object', async () => {
        (await server.handle(new Request('http://arc.invalid/.cratis/availability?arguments=%5B1%5D')))!.status.should.equal(400);
    });

    it('should describe the structure of the application as a tree', () => {
        const tree = renderAvailabilityTree(server.availability!.parts);
        tree.should.contain("DockVessel: 'Fleet.Vessels.Dock.DockVessel'");
        tree.should.contain("PayInvoice: 'Fleet.Billing.Pay.PayInvoice'");
        tree.should.contain("Ping: 'Fleet.Open.Ping'");
    });
});
