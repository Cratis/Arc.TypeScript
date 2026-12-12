// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import { z } from 'zod';
import { ArcServer } from '../../ArcServer.js';
import type { Audit } from '../../auditing/Audit.js';
import type { AuditRecord } from '../../auditing/AuditRecord.js';
import { AuthenticationStatus } from '../../authentication/AuthenticationStatus.js';
import { availableFor } from '../../availability/AvailabilityExpression.js';
import { InMemoryAvailability } from '../../availability/sources.js';
import { defineCommand } from '../../commands/defineCommand.js';
import type { SwitchingOptions } from '../../switching/SwitchingOptions.js';

/** Records audited actions in memory. */
export class RecordedAudit implements Audit {
    readonly records: AuditRecord[] = [];
    record(record: AuditRecord): void { this.records.push(record); }
}

/** The caller named by `x-test-user`, in the roles of `x-test-roles`. */
export const caller = (user: string, roles = ''): Record<string, string> => ({ 'x-test-user': user, 'x-test-roles': roles });

export const send = (server: ArcServer, path: string, headers: Record<string, string> = {}, method = 'POST'): Promise<Response | null> =>
    server.handle(new Request(`http://arc.invalid${path}`, method === 'GET' ? { headers } :
        { method, body: '{}', headers: { 'content-type': 'application/json', ...headers } }));

export const dock = '/api/fleet/vessels/dock/dock-vessel';
export const pay = '/api/fleet/billing/pay/pay-invoice';

/**
 * A server declaring the audiences Plus and Preview and the Staging rehearsal, which grants Plus and suspends Fleet/Billing.
 * `DockVessel` is for Plus; `PayInvoice` is open. Nobody holds an audience.
 */
export function aRehearsingServer(environmentName: 'Production' | 'Development', switching: SwitchingOptions = {}, audit = new RecordedAudit()):
    { server: ArcServer; audit: RecordedAudit; handled: string[] } {
    const memory = new InMemoryAvailability();
    const handled: string[] = [];
    const server = new ArcServer({
        environmentName,
        generatedApis: { segmentsToSkipForRoute: 0 },
        rehearsals: [{ name: 'Staging', description: 'Against the partners\' test systems', grants: ['Plus'], suspends: ['Fleet/Billing'] }],
        switching,
        audit,
        availability: { audienceSource: memory, suspensionSource: memory,
            definition: { audiences: [{ name: 'Preview' }, { name: 'Plus', description: 'The paid plan' }] } },
        authentication: [request => {
            const user = request.headers.get('x-test-user');
            return user ? { status: AuthenticationStatus.Authenticated, principal: { id: user, isAuthenticated: true,
                roles: (request.headers.get('x-test-roles') ?? '').split(',').filter(role => role.length > 0) } } : { status: AuthenticationStatus.Anonymous };
        }],
        identityDetails: { schema: z.object({}), provide: () => ({}) },
        commands: [
            defineCommand({ name: 'DockVessel', namespace: 'Fleet.Vessels.Dock', schema: z.object({}), availability: availableFor('Plus'),
                handle: () => { handled.push('DockVessel'); return 'docked'; } }),
            defineCommand({ name: 'PayInvoice', namespace: 'Fleet.Billing.Pay', schema: z.object({}),
                handle: () => { handled.push('PayInvoice'); return 'paid'; } })
        ]
    });
    return { server, audit, handled };
}
