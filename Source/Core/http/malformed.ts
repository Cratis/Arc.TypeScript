// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import { describeValidation } from '../localization/validationDescriptor.js';
import { hasLocalization } from '../localization/uiLanguage.js';
import type { ExecutionContext } from '../execution/ExecutionContext.js';
import type { ValidationResult } from '../validation/ValidationResult.js';

export function malformed(context: ExecutionContext, detail?: string): ValidationResult[] {
    const result: ValidationResult = { severity: 3, message: 'Malformed request', members: [], reason: 'malformedRequest' };
    return [detail ? describeValidation(result, hasLocalization(context), detail) : result];
}
