// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import type { AuditRecord } from './AuditRecord.js';

/**
 * Where audited actions, such as selecting rehearsals and using availability overrides, are recorded. The default,
 * {@link LoggingAudit}, writes a structured log entry and an OpenTelemetry span event. Recording never fails the request it
 * audits: a failure is passed to the server's logger.
 */
export interface Audit {
    record(record: AuditRecord): void | Promise<void>;
}
