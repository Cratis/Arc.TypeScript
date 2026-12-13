// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import { ArcApplicationBuilder, AuditAction } from '@cratis/arc.core';
import type { IChronicleClient } from '@cratis/chronicle';
import { withChronicle } from '../withChronicle.js';

describe('when the application declares rehearsals', () => {
    let registered: string[];
    let appended: string[];
    let dispose: () => Promise<void>;
    beforeEach(async () => {
        registered = [];
        appended = [];
        let allRegistered!: () => void;
        const registering = new Promise<void>(resolve => { allRegistered = resolve; });
        const client = { getEventStore: (_: string, namespace: string) => Promise.resolve({
            branches: { registerRehearsal: (rehearsal: string, allowMerge: boolean) => {
                registered.push(`${namespace}/${rehearsal}/${allowMerge}`);
                if (registered.length === 2) allRegistered();
                return Promise.resolve();
            } },
            eventLog: { append: (source: string) => { appended.push(`${namespace}/${source}`); return Promise.resolve({ isSuccess: true }); } }
        }) } as unknown as IChronicleClient;
        const builder = new ArcApplicationBuilder({ audit: { record: () => undefined } })
            .addRehearsal('Staging', { chronicle: { allowMerge: true } }).addRehearsal('Demo');
        withChronicle(builder, { client, eventStore: 'Orders' });
        const application = await builder.build();
        dispose = () => application.dispose();
        await registering;
        await application.server.audit.record({ action: AuditAction.NonDefaultContextAccepted, subject: 'tess', tenant: 'acme', rehearsal: 'Staging' });
    });
    afterEach(() => dispose());
    it('should register them in the default namespace at startup, with their merge setting', () =>
        registered.should.deep.equal(['Default/Staging/true', 'Default/Demo/false']));
    it('should append the audit trail to the tenant\'s production event log', () => appended.should.deep.equal(['acme/tess']));
});
