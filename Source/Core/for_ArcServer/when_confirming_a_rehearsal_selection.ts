// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import { afterEach, beforeEach, describe, it, should } from 'vitest';
import type { ArcServer } from '../ArcServer.js';
import { AuditAction } from '../auditing/AuditAction.js';
import { aRehearsingServer, caller, send, type RecordedAudit } from './given/a_rehearsing_server.js';

should();
const selectable = (purpose: string, rehearsal = 'Staging') => `/.cratis/rehearsals/selectable?purpose=${purpose}&rehearsal=${rehearsal}`;

describe('when AuthProxy confirms rehearsal selections', () => {
    let server: ArcServer;
    let audit: RecordedAudit;
    let confirmed: Response;
    let refused: Response;
    let revalidated: Response;
    let revoked: Response;
    let unknownPurpose: Response;
    let anonymous: Response;
    beforeEach(async () => {
        ({ server, audit } = aRehearsingServer('Production', { allowRehearsalSwitching: true, rehearsalRoles: 'Tester',
            overridePermission: 'narrow', overrideRoles: 'Tester' }));
        confirmed = (await send(server, selectable('select'), caller('tess', 'Tester'), 'GET'))!;
        refused = (await send(server, selectable('select', 'Forged%0Aentry'), caller('reid', 'Reader'), 'GET'))!;
        revalidated = (await send(server, selectable('revalidate'), caller('tess', 'Tester'), 'GET'))!;
        revoked = (await send(server, selectable('revalidate'), caller('reid', 'Reader'), 'GET'))!;
        unknownPurpose = (await send(server, selectable('peek'), caller('tess', 'Tester'), 'GET'))!;
        anonymous = (await send(server, selectable('select'), {}, 'GET'))!;
    });
    afterEach(() => server.dispose());

    it('should confirm the rehearsals and the override permission of the caller', async () =>
        (await confirmed.json()).should.deep.equal({ rehearsals: ['Staging'], overridePermission: 'narrow' }));
    it('should confirm nothing to a caller the policy refuses', async () =>
        (await refused.json()).should.deep.equal({ rehearsals: [], overridePermission: 'none' }));
    it('should still confirm an earlier selection that holds', async () =>
        (await revalidated.json()).should.deep.equal({ rehearsals: ['Staging'], overridePermission: 'narrow' }));
    it('should no longer confirm an earlier selection that does not hold', async () =>
        (await revoked.json()).should.deep.equal({ rehearsals: [], overridePermission: 'none' }));
    it('should refuse an unknown purpose with 400', () => unknownPurpose.status.should.equal(400));
    it('should require an authenticated caller', () => anonymous.status.should.equal(401));
    it('should not be cached', () => confirmed.headers.get('cache-control')!.should.equal('no-store'));
    it('should audit selections and refused revalidations, never an invalid name', () => audit.records.should.deep.equal([
        { action: AuditAction.RehearsalSelectionConfirmed, subject: 'tess', tenant: undefined, rehearsal: 'Staging', detail: 'narrow' },
        { action: AuditAction.RehearsalSelectionRefused, subject: 'reid', tenant: undefined, rehearsal: undefined, detail: 'none' },
        { action: AuditAction.RehearsalRevalidationRefused, subject: 'reid', tenant: undefined, rehearsal: 'Staging', detail: 'none' }
    ]));
});

describe('when confirming selections on a host that offers none', () => {
    let server: ArcServer;
    let response: Response | null;
    beforeEach(async () => {
        ({ server } = aRehearsingServer('Production'));
        response = await send(server, selectable('select'), caller('tess', 'Tester'), 'GET');
    });
    afterEach(() => server.dispose());

    it('should not map the endpoint', () => (response === null).should.equal(true));
});
