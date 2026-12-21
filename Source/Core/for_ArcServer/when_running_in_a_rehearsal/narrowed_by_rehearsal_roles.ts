// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import { afterEach, beforeEach, describe, it, should } from 'vitest';
import type { ArcServer } from '../../ArcServer.js';
import { AuditAction } from '../../auditing/AuditAction.js';
import { aRehearsingServer, caller, dock, send, type RecordedAudit } from '../given/a_rehearsing_server.js';

should();
describe('when running in a rehearsal narrowed by the deprecated rehearsal roles', () => {
    let server: ArcServer;
    let audit: RecordedAudit;
    let developer: Response;
    let tester: { status: number; body: unknown };
    let selectable: unknown;
    beforeEach(async () => {
        ({ server, audit } = aRehearsingServer('Production', { allowRehearsalSwitching: true, rehearsalRoles: 'Developer' }));
        developer = (await send(server, dock, { ...caller('dave', 'Developer'), 'x-cratis-rehearsal': 'Staging' }))!;
        const refused = (await send(server, dock, { ...caller('tess', 'Tester'), 'x-cratis-rehearsal': 'Staging' }))!;
        tester = { status: refused.status, body: await refused.json() };
        selectable = await (await send(server, '/.cratis/rehearsals/selectable?purpose=select&rehearsal=Staging', caller('tess', 'Tester'), 'GET'))!.json();
    });
    afterEach(() => server.dispose());

    it('should accept a caller that passes the gates and holds the role', () => developer.status.should.equal(200));
    it('should refuse a caller that passes the gates without the role as forbidden', () =>
        tester.should.deep.equal({ status: 403, body: { refusal: 'forbidden' } }));
    it('should not confirm the rehearsal for that caller', () =>
        selectable!.should.deep.equal({ rehearsals: [], overridePermission: 'none', refusal: 'forbidden' }));
    it('should audit the refusals', () => audit.records.filter(_ => _.subject === 'tess').map(_ => [_.action, _.refusal]).should.deep.equal([
        [AuditAction.RehearsalSelectionRefused, 'forbidden'], [AuditAction.RehearsalSelectionRefused, 'forbidden']]));
});
