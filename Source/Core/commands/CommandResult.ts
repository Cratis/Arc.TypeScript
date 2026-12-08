// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import type { ValidationResult } from '../validation/ValidationResult.js';
import type { CommandRecoverySummary } from './CommandRecoverySummary.js';
import type { CommandOperationOutcome } from './CommandOperationOutcome.js';
export interface CommandResult<T = unknown> {
    correlationId: string;
    isAuthorized: boolean;
    validationResults: ValidationResult[];
    exceptionMessages: string[];
    exceptionStackTrace: string;
    authorizationFailureReason: string;
    /** The same request can succeed when retried: the server could not decide. */
    isRetryable?: boolean;
    isValid: boolean;
    hasExceptions: boolean;
    isSuccess: boolean;
    response?: T;
    /** Backend-only recovery observations (not serialized). */
    readonly recovery?: CommandRecoverySummary;
    readonly operationOutcomes?: readonly CommandOperationOutcome[];
}
