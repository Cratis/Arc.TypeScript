// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import { afterEach, beforeEach, describe, it, should } from 'vitest';
import type { ArcServer } from '../../ArcServer.js';
import { AuditAction } from '../../auditing/AuditAction.js';
import { aRehearsingServer, caller, dock, pay, send, type RecordedAudit } from '../given/a_rehearsing_server.js';

should();
describe('when running in a rehearsal the switching policy allows', () => {
    let server: ArcServer;
    let audit: RecordedAudit;
    let docked: Response;
    let paid: Response;
    let production: Response;
    beforeEach(async () => {
        ({ server, audit } = aRehearsingServer('Production', { allowRehearsalSwitching: true, rehearsalRoles: 'Tester' }));
        const rehearsing = { ...caller('tess', 'Tester'), 'x-cratis-rehearsal': 'staging' };
        docked = (await send(server, dock, rehearsing))!;
        paid = (await send(server, pay, rehearsing))!;
        production = (await send(server, dock, caller('tess', 'Tester')))!;
    });
    afterEach(() => server.dispose());

    it('should grant the audiences of the preset', () => docked.status.should.equal(200));
    it('should suspend the parts of the preset', async () => {
        paid.status.should.equal(403);
        (await paid.json()).authorizationFailureReason.should.equal('Suspended');
    });
    it('should leave production as it is', () => production.status.should.equal(403));
    it('should audit each accepted request in the rehearsal', () => audit.records.should.deep.equal([0, 1].map(() => ({
        action: AuditAction.NonDefaultContextAccepted, subject: 'tess', tenant: undefined, rehearsal: 'Staging', detail: 'Policy' }))));
});
