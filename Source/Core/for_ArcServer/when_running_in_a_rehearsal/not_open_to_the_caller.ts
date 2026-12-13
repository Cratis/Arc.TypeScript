// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import { afterEach, beforeEach, describe, it, should } from 'vitest';
import type { ArcServer } from '../../ArcServer.js';
import { AuditAction } from '../../auditing/AuditAction.js';
import { aRehearsingServer, caller, dock, send, type RecordedAudit } from '../given/a_rehearsing_server.js';

should();
describe('when running in a rehearsal that is not open to the caller', () => {
    let server: ArcServer;
    let audit: RecordedAudit;
    let notAvailable: { status: number; body: Record<string, unknown> };
    let forbidden: Record<string, unknown>;
    let ungated: Record<string, unknown>;
    let listing: Record<string, unknown>;
    beforeEach(async () => {
        ({ server, audit } = aRehearsingServer('Production', { allowRehearsalSwitching: true }));
        const refused = async (user: string, role: string, rehearsal: string, path = dock) => {
            const response = (await send(server, path, { ...caller(user, role), 'x-cratis-rehearsal': rehearsal }, path === dock ? 'POST' : 'GET'))!;
            return { status: response.status, body: await response.json() as Record<string, unknown> };
        };
        // olga satisfies the policy but holds no audience the rehearsal is available for: availability is decided first.
        notAvailable = await refused('olga', 'Tester', 'Staging');
        forbidden = (await refused('reid', 'Reader', 'Staging')).body;
        ungated = (await refused('tess', 'Tester', 'Demo')).body;
        listing = (await refused('reid', 'Reader', 'Staging', '/.cratis/commands')).body;
    });
    afterEach(() => server.dispose());

    it('should refuse a caller it is not available to with 403', () => notAvailable.status.should.equal(403));
    it('should tell a caller it is not available to', () => notAvailable.body.refusal!.should.equal('not-available'));
    it('should answer with the refusal alone', () => notAvailable.body.should.deep.equal({ refusal: 'not-available' }));
    it('should tell a caller its policy refuses that it is forbidden', () => forbidden.refusal!.should.equal('forbidden'));
    it('should forbid a rehearsal that declares no gate', () => ungated.refusal!.should.equal('forbidden'));
    it('should answer other endpoints with the refusal alone', () => listing.should.deep.equal({ refusal: 'forbidden' }));
    it('should audit each refusal', () => audit.records.map(_ => [_.action, _.subject, _.rehearsal, _.refusal]).should.deep.equal([
        [AuditAction.RehearsalSelectionRefused, 'olga', 'Staging', 'not-available'],
        [AuditAction.RehearsalSelectionRefused, 'reid', 'Staging', 'forbidden'],
        [AuditAction.RehearsalSelectionRefused, 'tess', 'Demo', 'forbidden'],
        [AuditAction.RehearsalSelectionRefused, 'reid', 'Staging', 'forbidden']]));
});
