// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import type { ArcOptions } from '../ArcOptions.js';
import type { Principal } from '../identity/Principal.js';
import type { Audit } from './Audit.js';
import { AuditAction } from './AuditAction.js';
import type { AuditRecord } from './AuditRecord.js';

/** The subject an audit record names for a caller: its id when authenticated, otherwise none. */
export function auditSubjectOf(principal: Principal | undefined): string | undefined {
    return principal?.isAuthenticated === true ? principal.id : undefined;
}

/** Record an audited action. A failure to record is passed to the server's logger and never fails the request. */
export async function recordAudit(audit: Audit, record: AuditRecord, options: Pick<ArcOptions, 'logger'>, correlationId: string): Promise<void> {
    try {
        await audit.record(record);
    } catch (error) {
        try {
            await options.logger?.(new Error(`The audited action ${AuditAction[record.action]} could not be recorded`, { cause: error }), correlationId);
        } catch {
            // The logger failing as well must not fail the audited request.
        }
    }
}
