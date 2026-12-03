// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import type { MessageArguments } from './MessageArguments.js';
import { scalarMessageArguments } from './MessageArguments.js';
import { Severity } from './Severity.js';
import type { ValidationResultOptions } from './ValidationResultOptions.js';

/** A validation issue returned by a command or query. */
export interface ValidationResult {
    severity: Severity;
    message: string;
    members: string[];
    reason: string;
    reasonDetail?: string;
    messageArguments?: MessageArguments;
    state?: unknown;
}
export const validation = (message: string, members: string[] = [], reason = 'rule', severity: Severity = Severity.Error): ValidationResult =>
    ({ severity, message, members, reason });

function result(severity: Severity, message: string, options?: ValidationResultOptions): ValidationResult {
    return {
        severity, message, members: options?.members ?? [], reason: options?.reason ?? 'rule',
        ...(options?.state !== undefined && { state: options.state }),
        ...(options?.reasonDetail !== undefined && { reasonDetail: options.reasonDetail }),
        ...(options?.messageArguments !== undefined && { messageArguments: scalarMessageArguments(options.messageArguments) })
    };
}

/** Construct validation results at a chosen severity, without positional metadata arguments. */
export const ValidationResult = Object.freeze({
    /** Create an informational result. */
    information: (message: string, options?: ValidationResultOptions): ValidationResult => result(Severity.Information, message, options),
    /** Create a warning result. */
    warning: (message: string, options?: ValidationResultOptions): ValidationResult => result(Severity.Warning, message, options),
    /** Create an error result. */
    error: (message: string, options?: ValidationResultOptions): ValidationResult => result(Severity.Error, message, options)
});
