// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import { z } from 'zod';
import { ArcServer } from '../../../ArcServer.js';
import { availableFor, availableWith } from '../../../availability/AvailabilityExpression.js';
import { InMemoryAvailability, type AudienceSource } from '../../../availability/sources.js';
import { defineCommand } from '../../../commands/defineCommand.js';
import { defineQuery } from '../../../queries/defineQuery.js';

export const post = (server: ArcServer, path: string, body: unknown = {}, headers: Record<string, string> = {}): Promise<Response | null> =>
    server.handle(new Request(`http://arc.invalid${path}`, { method: 'POST', body: JSON.stringify(body), headers: { 'content-type': 'application/json', ...headers } }));

/** A server whose `Dock` command is for Plus, whose `Pay` command is for the block Paid, and whose `Ping` query is open. */
export function serverWith(memory: InMemoryAvailability, audienceSource: AudienceSource = memory): ArcServer {
    return new ArcServer({
        generatedApis: { segmentsToSkipForRoute: 0 },
        availability: {
            audienceSource, suspensionSource: memory,
            definition: { blocks: { Paid: availableFor('Plus', 'Admin') }, scopes: [{ namespace: 'Fleet.Billing', gate: availableWith('Paid') }] }
        },
        commands: [
            defineCommand({ name: 'DockVessel', namespace: 'Fleet.Vessels.Dock', schema: z.object({}), availability: availableFor('Plus'), handle: () => 'docked' }),
            defineCommand({ name: 'PayInvoice', namespace: 'Fleet.Billing.Pay', schema: z.object({}), handle: () => 'paid' })
        ],
        queries: [defineQuery({ name: 'Ping', namespace: 'Fleet.Open', schema: z.object({}), perform: () => 'pong' })]
    });
}
