// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import { trace } from '@opentelemetry/api';
import type { ArcOptions } from '../ArcOptions.js';
import type { Audit } from '../auditing/Audit.js';
import { AuditAction } from '../auditing/AuditAction.js';
import { AuditTelemetry } from '../auditing/AuditTelemetry.js';
import { auditSubjectOf, recordAudit } from '../auditing/recordAudit.js';
import { decodeAvailabilityOverrides } from '../availability/AvailabilityOverrideEncoding.js';
import type { AvailabilityOverrideManifest } from '../availability/AvailabilityOverrideManifest.js';
import { isEmptyAvailabilityOverrides, noAvailabilityOverrides, permittedAvailabilityOverrides, type AvailabilityOverrides } from '../availability/AvailabilityOverrides.js';
import type { ExecutionContext } from '../execution/ExecutionContext.js';
import type { Switching } from '../switching/Switching.js';
import { isElevatedRehearsalContext, type RehearsalContext } from './RehearsalContext.js';
import type { AcceptedRehearsal } from './RehearsalResolution.js';
import { RehearsalNotAllowed } from './RehearsalNotAllowed.js';
import { RehearsalMismatch, rehearsalMismatchOf } from './RehearsalMismatch.js';
import { RehearsalTrust } from './RehearsalTrust.js';
import { RehearsalHeaders } from './RehearsalHeaders.js';
import { RehearsalRefusal, rehearsalRefusalWireForm } from './RehearsalRefusal.js';
import type { SwitchingCaller } from '../switching/SwitchingCaller.js';
import { forwardedRehearsalProofOf } from '../authentication/forwardedIdentity/ForwardedRehearsalProof.js';

/** What admitting a request into its rehearsal needs from the server. */
export interface RehearsalAdmissionHost {
    readonly options: Pick<ArcOptions, 'logger'>;
    readonly switching: Switching;
    readonly audit: Audit;
    /** The entries overrides are decoded against; undefined when the server does not use availability. */
    overrideManifest(): Promise<AvailabilityOverrideManifest | undefined>;
}

async function report(host: RehearsalAdmissionHost, message: string, correlationId: string): Promise<void> {
    try { await host.options.logger?.(new Error(message), correlationId); }
    catch { /* A failing logger never changes the admission. */ }
}

async function decode(host: RehearsalAdmissionHost, resolution: AcceptedRehearsal, correlationId: string): Promise<AvailabilityOverrides> {
    if (resolution.overrides === undefined) return noAvailabilityOverrides;
    const manifest = await host.overrideManifest();
    const decoded = manifest === undefined ? { failure: 'the host does not use availability' } : decodeAvailabilityOverrides(resolution.overrides, manifest);
    if ('failure' in decoded) {
        await report(host, `The availability overrides of a request could not be applied and were dropped: ${decoded.failure}`, correlationId);
        return noAvailabilityOverrides;
    }
    return permittedAvailabilityOverrides(decoded.overrides, resolution.overridePermission);
}

async function audit(host: RehearsalAdmissionHost, admitted: RehearsalContext, context: ExecutionContext, tenant: string | undefined): Promise<void> {
    const subject = auditSubjectOf(context.principal);
    const rehearsal = admitted.rehearsal?.name;
    // AuthProxy's confirmation was audited by the application when the caller selected the rehearsal.
    if (rehearsal !== undefined && (admitted.trust === RehearsalTrust.Development || admitted.trust === RehearsalTrust.Policy))
        await recordAudit(host.audit, { action: AuditAction.NonDefaultContextAccepted, subject, tenant, rehearsal,
            detail: admitted.trust }, host.options, context.correlationId);
    if (!isEmptyAvailabilityOverrides(admitted.overrides))
        await recordAudit(host.audit, { action: AuditAction.AvailabilityOverridesUsed, subject, tenant, rehearsal,
            detail: admitted.overridePermission }, host.options, context.correlationId);
}

async function auditRefusal(host: RehearsalAdmissionHost, request: Request, refusal: RehearsalRefusal, context: ExecutionContext,
    tenant: () => Promise<string | undefined>): Promise<void> {
    // A malformed name is never written to the audit trail, and an anonymous caller selected nothing.
    if (refusal === RehearsalRefusal.Malformed || context.principal?.isAuthenticated !== true) return;
    let tenantId: string | undefined;
    try { tenantId = await tenant(); }
    catch { tenantId = undefined; }
    await recordAudit(host.audit, { action: AuditAction.RehearsalSelectionRefused, subject: auditSubjectOf(context.principal), tenant: tenantId,
        rehearsal: request.headers.get(RehearsalHeaders.rehearsal)?.trim(), refusal: rehearsalRefusalWireForm(refusal) }, host.options, context.correlationId);
}

/**
 * Admit an authenticated request into its rehearsal context: resolve it under the trust rules, decode the overrides the
 * caller may apply, tag the active span and audit what is not the default. HTTP requests, WebSocket upgrades and
 * server-sent event streams are admitted the same way.
 * @param tenant Resolves the tenant of the request on first use; defaults to the tenant of the context.
 * @throws {@link RehearsalNotAllowed} when the request asks for a rehearsal it may not run in.
 * @throws {@link RehearsalMismatch} when the request expects another rehearsal than the one it runs in.
 */
export async function admitRehearsal(host: RehearsalAdmissionHost, request: Request, context: ExecutionContext,
    tenant: () => Promise<string | undefined> = () => Promise.resolve(context.tenantId)): Promise<RehearsalContext> {
    const caller: SwitchingCaller = { principal: context.principal, tenant, correlationId: context.correlationId };
    const resolution = await host.switching.resolve(request.headers, caller, forwardedRehearsalProofOf(request));
    if (!resolution.accepted) {
        await report(host, `A request asked for a rehearsal it may not run in and was refused: ${resolution.refusal}`, context.correlationId);
        await auditRefusal(host, request, resolution.refusal, context, tenant);
        throw new RehearsalNotAllowed(resolution.refusal);
    }
    const mismatch = rehearsalMismatchOf(request.headers.get(RehearsalHeaders.expectedRehearsal), resolution.rehearsal?.name);
    if (mismatch !== undefined) throw new RehearsalMismatch(mismatch);
    const admitted: RehearsalContext = Object.freeze({ rehearsal: resolution.rehearsal, overrides: await decode(host, resolution, context.correlationId),
        overridePermission: resolution.overridePermission, trust: resolution.trust });
    const span = trace.getActiveSpan();
    if (admitted.rehearsal !== undefined) span?.setAttribute(AuditTelemetry.rehearsal, admitted.rehearsal.name);
    span?.setAttribute(AuditTelemetry.selectionElevated, isElevatedRehearsalContext(admitted));
    if (isElevatedRehearsalContext(admitted)) {
        const tenantId = await tenant();
        if (tenantId !== undefined) span?.setAttribute(AuditTelemetry.tenant, tenantId);
        await audit(host, admitted, context, tenantId);
    } else if (context.tenantId !== undefined) span?.setAttribute(AuditTelemetry.tenant, context.tenantId);
    return admitted;
}
