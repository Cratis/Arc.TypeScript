// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import { z } from 'zod';
import type { ExecutionContext } from '../execution/ExecutionContext.js';
import type { ArcOptions } from '../ArcOptions.js';
import type { QueryDefinition } from './QueryDefinition.js';
import type { QueryResult } from './QueryResult.js';
import type { ValidationResult } from '../validation/ValidationResult.js';
import { authorized } from '../authorization/authorized.js';
import { queryResult } from './createQueryResult.js';
import { parseOperationInput, describeInvalidInput } from '../localization/validationDescriptor.js';
import { hasLocalization } from '../localization/uiLanguage.js';
import { malformed } from '../http/malformed.js';
import { renderQuery } from './renderQuery.js';
import { observe } from '../execution/observability.js';
import { WellKnownTelemetryNames } from '../execution/WellKnownTelemetryNames.js';
import type { Operation } from '../http/Operation.js';
import { ClientOperationKind } from '../introspection/ClientOperationKind.js';
import { fullyQualifiedName } from '../http/fullyQualifiedName.js';
import { recordFailure } from '../execution/failureTracking.js';
import { throwIfCanceled } from '../execution/throwIfCanceled.js';
import { ServiceDependencyError } from '../dependencyInjection/ServiceDependencyError.js';
import { prepareDependencies, dependencyFailure, validate, validatorFailure } from '../commands/OperationValidation.js';
import { InvalidQuerySort } from './InvalidQuerySort.js';
import { QueryPagingRequired } from './QueryPagingRequired.js';
import { validation } from '../validation/ValidationResult.js';
import { runQueryFilters } from './runQueryFilters.js';
import type { QueryContext } from './QueryContext.js';
import { callerIdentityUnavailable, withoutCallerIdentity } from './callerIdentity.js';
import { withOperationName } from '../execution/withOperationName.js';

function querySchema(schema: z.ZodType): Record<string, unknown> {
    const json = z.toJSONSchema(schema);
    if (schema instanceof z.ZodObject) json.required = Object.entries(schema.shape)
        .filter(([, field]) => !field.safeParse(undefined).success).map(([name]) => name);
    return json;
}
function invalidInputResult(definition: { readonly schema: z.ZodType }, input: unknown, context: ExecutionContext,
    parsed: { readonly error: z.ZodError }): QueryResult {
    const findings = malformed(context);
    const validationResults = hasLocalization(context)
        ? [describeInvalidInput(findings[0]!, definition.schema, input, parsed.error.issues, false)] : findings;
    return queryResult(context, { validationResults });
}

function validationStageFailure(context: ExecutionContext, error: unknown): QueryResult {
    if (context.signal.aborted) throw context.signal.reason ?? error;
    const failure = queryResult(context, { validationResults: error instanceof ServiceDependencyError ? dependencyFailure(error) : validatorFailure() });
    recordFailure(failure, error);
    return failure;
}

function queryFailureResult(context: ExecutionContext, error: unknown): QueryResult {
    if (error instanceof QueryPagingRequired) return queryResult(context, {
        validationResults: [validation(error.message, ['Size'])]
    });
    if (error instanceof InvalidQuerySort) return queryResult(context, {
        validationResults: [validation(error.message, ['sorting.field'])]
    });
    const failure = queryResult(context, { exceptionMessages: [String(error)], exceptionStackTrace: error instanceof Error ? error.stack ?? '' : '', ...(error instanceof ServiceDependencyError ? { validationResults: dependencyFailure(error) } : {}) });
    recordFailure(failure, error);
    return failure;
}

export function queryOperation<S extends z.ZodType, T>(definition: QueryDefinition<S, T>, route: string,
    observable = false, serverOptions: ArcOptions = {}): Operation {
    const operationName = fullyQualifiedName(definition);
    return {
        ...definition, kind: ClientOperationKind.Query, route, fullyQualifiedName: operationName,
        dynamicAuthorization: typeof definition.authorize === 'function',
        inputSchema: definition.wireInputSchema ?? querySchema(definition.schema),
        async run(rawInput, context, options = {}): Promise<QueryResult> {
            try {
                throwIfCanceled(context, 'Query canceled');
                // A caller-identity value never comes from the request: drop spoofed keys and refuse an unidentified caller
                // before authorization, policies, filters or the handler see anything.
                const input = withoutCallerIdentity(rawInput, definition.callerIdentities);
                if (callerIdentityUnavailable(definition.callerIdentities, context)) return queryResult(context, { isAuthorized: false });
                const allowed = await authorized(definition.authorization, context, serverOptions.authorizationPolicies ?? {}, definition, input);
                throwIfCanceled(context, 'Query canceled');
                if (!allowed) return queryResult(context, { isAuthorized: false });
                const parsed = parseOperationInput(definition.schema, input, context);
                const permitted = parsed.success && definition.authorize ? await definition.authorize(parsed.data, context) : true;
                throwIfCanceled(context, 'Query canceled');
                if (!permitted) return queryResult(context, { isAuthorized: false });
                const filterContext: QueryContext = withOperationName(
                    { ...context, query: parsed.success ? parsed.data : input, options }, operationName);
                const admission = await runQueryFilters(filterContext, serverOptions, true);
                if (!admission.isSuccess) return admission;
                if (!parsed.success) {
                    return invalidInputResult(definition, input, context, parsed);
                }
                const value = parsed.data;
                const filtered = await runQueryFilters(filterContext, serverOptions, false);
                if (!filtered.isSuccess) return filtered;
                throwIfCanceled(context, 'Query canceled');
                let issues: ValidationResult[];
                try {
                    await prepareDependencies(definition.handlerDependencies, definition.validatorDependencies, false);
                    throwIfCanceled(context, 'Query canceled');
                    issues = await observe(WellKnownTelemetryNames.queryFilterSpan, context.correlationId,
                        { query_name: operationName }, () =>
                            validate([definition.validate, ...(definition.filters ?? [])], value, context));
                    throwIfCanceled(context, 'Query canceled');
                } catch (error) {
                    return validationStageFailure(context, error);
                }
                if (issues.length) return queryResult(context, { validationResults: issues });
                throwIfCanceled(context, 'Query canceled');
                await prepareDependencies(definition.handlerDependencies);
                throwIfCanceled(context, 'Query canceled');
                const data = await definition.perform(value, context, options);
                throwIfCanceled(context, 'Query canceled');
                return observable ? queryResult(context, { data }) : await renderQuery(definition, data, context, options, serverOptions);
            } catch (error) {
                return queryFailureResult(context, error);
            }
        }
    };
}
