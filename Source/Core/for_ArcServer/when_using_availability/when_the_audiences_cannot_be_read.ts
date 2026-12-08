// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import { afterEach, beforeEach, describe, it, should } from 'vitest';
import type { ArcServer } from '../../ArcServer.js';
import { InMemoryAvailability } from '../../availability/sources.js';
import { post, serverWith } from './given/a_server.js';

should();
describe('when the audiences cannot be read', () => {
    let server: ArcServer;
    let response: Response;
    beforeEach(async () => {
        server = serverWith(new InMemoryAvailability(), { grants: () => { throw new Error('the audience store is down'); } });
        response = (await post(server, '/api/fleet/vessels/dock/dock-vessel'))!;
    });
    afterEach(() => server.dispose());

    it('should answer that the request can be retried, with 503, and not deny it', () => response.status.should.equal(503));
    it('should say it is retryable', async () => (await response.json()).isRetryable.should.be.true);
});
