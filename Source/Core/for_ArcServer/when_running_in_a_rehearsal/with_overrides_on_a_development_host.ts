// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import { afterEach, beforeEach, describe, it, should } from 'vitest';
import type { ArcServer } from '../../ArcServer.js';
import { AuditAction } from '../../auditing/AuditAction.js';
import { AvailabilitySwitch, encodeAvailabilityOverrides } from '../../availability/AvailabilityOverrideEncoding.js';
import { aRehearsingServer, dock, pay, send, type RecordedAudit } from '../given/a_rehearsing_server.js';

should();
describe('when running with availability overrides on a Development host', () => {
    let server: ArcServer;
    let audit: RecordedAudit;
    let switchedOn: Response;
    let switchedOff: Response;
    let suspended: Response;
    let stale: Response;
    beforeEach(async () => {
        ({ server, audit } = aRehearsingServer('Development'));
        const manifest = (await server.overrideManifest())!;
        const overrides = (switches: Record<string, AvailabilitySwitch>) =>
            ({ 'x-cratis-availability-overrides': encodeAvailabilityOverrides(manifest, switches) });
        switchedOn = (await send(server, dock, overrides({ 'audience:Plus': AvailabilitySwitch.On })))!;
        switchedOff = (await send(server, pay, overrides({ 'part:Fleet/Billing': AvailabilitySwitch.Off })))!;
        suspended = (await send(server, pay, { 'x-cratis-rehearsal': 'Staging', ...overrides({ 'part:Fleet': AvailabilitySwitch.On }) }))!;
        stale = (await send(server, dock, { 'x-cratis-availability-overrides': 'v1.0123456789abcdef.AQ' }))!;
    });
    afterEach(() => server.dispose());

    it('should switch an audience on for the request', () => switchedOn.status.should.equal(200));
    it('should switch a part off for the request', async () => {
        switchedOff.status.should.equal(403);
        (await switchedOff.json()).authorizationFailureReason.should.equal('NotAvailable');
    });
    it('should never switch a suspended part on', async () => (await suspended.json()).authorizationFailureReason.should.equal('Suspended'));
    it('should drop overrides of another manifest without failing the request', () => stale.status.should.equal(403));
    it('should audit every request that applies overrides', () => audit.records.filter(_ => _.action === AuditAction.AvailabilityOverridesUsed)
        .map(_ => _.detail).should.deep.equal(['widen', 'widen', 'widen']));
});
