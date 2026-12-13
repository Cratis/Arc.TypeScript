// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import { AuditAction } from '@cratis/arc.core';
import type { AuditRecord } from '@cratis/arc.core';
import type { IEventStore } from '@cratis/chronicle';
import { getEventTypeFor } from '@cratis/chronicle/events';
import { RehearsalSelectionRefused } from '../auditing/AuditEvents.js';
import { ChronicleAudit } from '../auditing/ChronicleAudit.js';

describe('when recording an audited action', () => {
    let recorded: AuditRecord[];
    let appended: { tenant: string | undefined; source: string; event: object }[];
    beforeEach(async () => {
        recorded = [];
        appended = [];
        const store = (tenant: string | undefined) => Promise.resolve({ eventLog: { append: (source: string, event: object) => {
            appended.push({ tenant, source, event });
            return Promise.resolve({ isSuccess: true });
        } } } as unknown as IEventStore);
        const audit = new ChronicleAudit({ record: record => { recorded.push(record); } }, store);
        await audit.record({ action: AuditAction.RehearsalSelectionRefused, subject: 'olga', tenant: 'acme', rehearsal: 'Staging', detail: 'none',
            refusal: 'not-available' });
        await audit.record({ action: AuditAction.NonDefaultContextAccepted, rehearsal: 'Staging', detail: 'Policy' });
    });
    it('should record with the audit it wraps', () => recorded.length.should.equal(2));
    it('should append to the production event log of the tenant, with the caller as event source', () =>
        appended.map(_ => [_.tenant, _.source]).should.deep.equal([['acme', 'olga'], [undefined, 'anonymous']]));
    it('should append the refusal', () => ({ ...appended[0]!.event }).should.deep.equal({ tenant: 'acme', rehearsal: 'Staging', detail: 'none',
        refusal: 'not-available' }));
    it('should use the event type of Arc on .NET', () => getEventTypeFor(RehearsalSelectionRefused).id.value.should.equal('RehearsalSelectionRefused'));
});
