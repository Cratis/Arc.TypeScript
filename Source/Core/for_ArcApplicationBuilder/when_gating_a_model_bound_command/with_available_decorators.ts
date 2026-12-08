// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import { available, command, InMemoryAvailability } from '../../index.js';
import { given } from '../../given.js';
import { an_application_builder } from '../given/an_application_builder.js';

@available.audience('Plus')
@command()
class DockVessel { handle(): string { return 'docked'; } }

@command()
class PingVessel { handle(): string { return 'pong'; } }

describe('when a model-bound command is gated with @available', given(an_application_builder, context => {
    const memory = new InMemoryAvailability();
    let before: number;
    let granted: number;
    let open: number;
    let unavailable: string[];
    const dock = (application: { server: { handle(request: Request): Promise<Response | null> } }, path: string) =>
        application.server.handle(new Request(`http://localhost/api/${path}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' }));

    beforeEach(async () => {
        const builder = context.create({ availability: { audienceSource: memory, suspensionSource: memory } });
        builder.add(DockVessel);
        builder.add(PingVessel);
        const application = await builder.build();
        try {
            before = (await dock(application, 'dock-vessel'))!.status;
            open = (await dock(application, 'ping-vessel'))!.status;
            memory.grantToSystem('Plus');
            granted = (await dock(application, 'dock-vessel'))!.status;
            unavailable = (await application.server.availability!.unavailable({ correlationId: 'x', principal: undefined, tenantId: undefined,
                signal: new AbortController().signal, allowedSeverity: 2 })).map(_ => _.name);
        } finally { await application.dispose(); }
    });

    it('should refuse it before the audience is granted', () => before.should.equal(403));
    it('should run it once the audience is granted', () => granted.should.equal(200));
    it('should leave a command with no declaration open', () => open.should.equal(200));
    it('should not list it as unavailable once it is available', () => unavailable.should.deep.equal([]));
}));
