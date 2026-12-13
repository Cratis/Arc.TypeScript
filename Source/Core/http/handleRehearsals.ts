// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import type { ArcServer } from '../ArcServer.js';
import { AuditAction } from '../auditing/AuditAction.js';
import { auditSubjectOf, recordAudit } from '../auditing/recordAudit.js';
import { noAvailabilityOverrides } from '../availability/AvailabilityOverrides.js';
import type { ExecutionContext } from '../execution/ExecutionContext.js';
import { isValidRehearsalName } from '../rehearsals/RehearsalName.js';
import { RehearsalRoutes } from '../rehearsals/RehearsalRoutes.js';
import type { SelectableRehearsals } from '../switching/SwitchingStatus.js';
import { switchingCaller } from '../switching/SwitchingCaller.js';
import type { EndpointResponse } from './EndpointResponse.js';

const ordinal = (a: string, b: string): number => a < b ? -1 : a > b ? 1 : 0;

function selectionAction(purpose: string, confirmed: boolean): AuditAction | undefined {
    if (purpose === 'select') return confirmed ? AuditAction.RehearsalSelectionConfirmed : AuditAction.RehearsalSelectionRefused;
    return confirmed ? undefined : AuditAction.RehearsalRevalidationRefused;
}

async function auditSelection(server: ArcServer, context: ExecutionContext, purpose: string, rehearsal: string | null,
    selectable: SelectableRehearsals): Promise<void> {
    if (!rehearsal?.trim()) return;
    const requested = rehearsal.trim().toLowerCase();
    const action = selectionAction(purpose, selectable.rehearsals.some(name => name.toLowerCase() === requested));
    if (action === undefined) return;
    // Only a valid name is recorded, so a caller cannot write arbitrary text into the audit trail.
    const confirmed = action === AuditAction.RehearsalSelectionConfirmed;
    await recordAudit(server.audit, { action, subject: auditSubjectOf(context.principal), tenant: context.tenantId,
        rehearsal: isValidRehearsalName(rehearsal.trim()) ? rehearsal.trim() : undefined, detail: selectable.overridePermission,
        refusal: confirmed ? undefined : selectable.refusal ?? 'forbidden' },
    server.options, context.correlationId);
}

/** Confirm to AuthProxy which rehearsals the caller may select and how far it may override availability. */
export async function handleSelectableRehearsals(server: ArcServer, request: Request, context: ExecutionContext,
    response: EndpointResponse): Promise<Response> {
    response.headers.set('cache-control', 'no-store');
    const query = new URL(request.url).searchParams;
    const purpose = query.get('purpose')?.toLowerCase();
    if (purpose !== 'select' && purpose !== 'revalidate') return response.send({ error: 'The purpose must be select or revalidate' }, 400);
    const selectable = await server.switching.selectable(switchingCaller(context.principal, context.tenantId, context.correlationId),
        query.get('rehearsal') ?? undefined);
    await auditSelection(server, context, purpose, query.get('rehearsal'), selectable);
    return response.send(selectable, 200);
}

/** Serve the declared rehearsals, or the availability model with the entries overrides are encoded against. */
export async function handleRehearsalDiscovery(server: ArcServer, path: string, context: ExecutionContext,
    response: EndpointResponse): Promise<Response> {
    if (path === RehearsalRoutes.rehearsals) {
        const caller = switchingCaller(context.principal, context.tenantId, context.correlationId);
        const rehearsals = [];
        for (const rehearsal of server.switching.rehearsals.all) rehearsals.push({ name: rehearsal.name, description: rehearsal.description,
            grants: rehearsal.grants, suspends: rehearsal.suspends, access: await server.switching.accessTo(caller, rehearsal) });
        return response.send(rehearsals, 200);
    }
    const availability = server.availability!;
    const manifest = await availability.overrideManifest();
    return response.send({
        overrides: context.rehearsal?.overrides ?? noAvailabilityOverrides,
        audiences: availability.declaredAudiences.map(audience => ({ name: audience.name, description: audience.description ?? '' }))
            .sort((a, b) => ordinal(a.name, b.name)),
        manifestVersion: manifest.version,
        entries: manifest.entries
    }, 200);
}
