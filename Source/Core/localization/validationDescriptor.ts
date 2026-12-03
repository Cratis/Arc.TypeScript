// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import { z } from 'zod';
import type { ExecutionContext } from '../execution/ExecutionContext.js';
import type { MessageArguments } from '../validation/MessageArguments.js';
import type { ValidationResult } from '../validation/ValidationResult.js';
import { hasLocalization } from './uiLanguage.js';

export function describeValidation(result: ValidationResult, localized: boolean, reasonDetail: string,
    messageArguments?: MessageArguments, reason = result.reason): ValidationResult {
    return localized ? { ...result, reason, reasonDetail, ...(messageArguments && { messageArguments }) } : result;
}

export function parseOperationInput<S extends z.ZodType>(schema: S, input: unknown, context: ExecutionContext): z.ZodSafeParseResult<z.output<S>> {
    // The parse-level map affects this operation only; do not change Zod's global locale.
    return schema.safeParse(input, hasLocalization(context) ? { error: () => 'Malformed request' } : undefined);
}

export function describeInvalidInput(result: ValidationResult, schema: z.ZodType, input: unknown,
    issues: readonly z.core.$ZodIssue[], command: boolean): ValidationResult {
    const issue = issues[0];
    const field = issue?.path[0];
    if (typeof field !== 'string' || !(schema instanceof z.ZodObject) || !Object.hasOwn(schema.shape, field))
        return describeValidation(result, true, command ? 'Arc.CommandBody' : 'Arc.ArgumentType');
    const missing = issue?.code === 'invalid_type' && input !== null && typeof input === 'object' &&
        (!Object.hasOwn(input, field) || Reflect.get(input, field) === undefined);
    if (command && !missing) return describeValidation(result, true, 'Arc.CommandBody');
    return describeValidation(result, true, missing ? 'Required' : 'Arc.ArgumentType', { field },
        command && missing ? 'rule' : result.reason);
}
