// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import { afterEach, beforeEach, describe, it, should } from 'vitest';
import { aRehearsingServer, caller, dock, send, type RecordedAudit } from '../given/a_rehearsing_server.js';
import type { ArcServer } from '../../ArcServer.js';

should();
describe('when running in a rehearsal without rehearsal switching outside Development', () => {
    let server: ArcServer;
    let audit: RecordedAudit;
    let handled: string[];
    let command: Response;
    let stream: Response;
    let listing: Response;
    beforeEach(async () => {
        ({ server, audit, handled } = aRehearsingServer('Production'));
        const headers = { ...caller('tess', 'Tester'), 'x-cratis-rehearsal': 'Staging' };
        command = (await send(server, dock, headers))!;
        stream = (await send(server, '/.cratis/queries/sse', headers, 'GET'))!;
        listing = (await send(server, '/.cratis/commands', headers, 'GET'))!;
    });
    afterEach(() => server.dispose());

    it('should refuse the command with 403 instead of running it in production', async () => {
        command.status.should.equal(403);
        (await command.json()).should.deep.equal({ refusal: 'switching-not-allowed' });
        handled.should.deep.equal([]);
    });
    it('should refuse an observable connection with 403', () => stream.status.should.equal(403));
    it('should refuse a discovery request with 403', () => listing.status.should.equal(403));
    it('should tell that the application does not allow switching', async () => (await listing.json()).should.deep.equal({ refusal: 'switching-not-allowed' }));
    it('should audit each refusal', () => audit.records.map(_ => _.refusal).should.deep.equal(['switching-not-allowed', 'switching-not-allowed', 'switching-not-allowed']));
});
