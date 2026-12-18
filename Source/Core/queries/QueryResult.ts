// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import type { ValidationResult } from '../validation/ValidationResult.js';
import type { Paging } from './Paging.js';
import type { ChangeSet } from './observable/ChangeSet.js';
export interface QueryResult<T = unknown> {
    correlationId: string;
    data?: T;
    changeSet?: ChangeSet<unknown>;
    isReady: boolean;
    /** How to wait for a first result; present only on a pending plain-HTTP observable snapshot. */
    notReadyHint?: string;
    isAuthorized: boolean;
    /** Why the query was refused, such as `NotAvailable` or `Suspended`; present only when it says. */
    authorizationFailureReason?: string;
    /** The same request can succeed when retried: the server could not decide. */
    isRetryable?: boolean;
    validationResults: ValidationResult[];
    exceptionMessages: string[];
    exceptionStackTrace: string;
    paging: Paging;
    isValid: boolean;
    hasExceptions: boolean;
    isSuccess: boolean;
}
