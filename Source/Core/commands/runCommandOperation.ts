// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import { z } from 'zod';
import type { ArcOptions } from '../ArcOptions.js';
import type { ExecutionContext } from '../execution/ExecutionContext.js';
import type { CommandDefinition } from './CommandDefinition.js';
import type { CommandResult } from './CommandResult.js';
import { authorized } from '../authorization/authorized.js';
import { commandResult } from './createCommandResult.js';
import { parseOperationInput, describeInvalidInput } from '../localization/validationDescriptor.js';
import { hasLocalization } from '../localization/uiLanguage.js';
import { malformed } from '../http/malformed.js';
import type { Operation } from '../http/Operation.js';
import { ClientOperationKind } from '../introspection/ClientOperationKind.js';
import { fullyQualifiedName } from '../http/fullyQualifiedName.js';
import { createCommandContext } from './createCommandContext.js';
import { CommandContextValues } from './CommandContextValues.js';
import { commandFailure, executeCommandOperation } from './executeCommandOperation.js';
import { runCommandFilters } from './runCommandFilters.js';
import type { CommandContext } from './CommandContext.js';
import { withOperationName } from '../execution/withOperationName.js';
import { throwIfCanceled } from '../execution/throwIfCanceled.js';

enum CommandOperationMode { Execute, Validate }

function deniedResult(execution: ExecutionContext, permitted: boolean): CommandResult | undefined {
    throwIfCanceled(execution, 'Command canceled');
    if (!permitted) return commandResult(execution, { isAuthorized: false });
    return undefined;
}

function minimalContextFor(execution: ExecutionContext, command: unknown, options: ArcOptions | undefined,
    operationName: string): CommandContext {
    return options
        ? withOperationName({ ...execution, command, key: undefined,
            values: new CommandContextValues(), readModelResolvers: options.readModelForCommandResolvers }, operationName)
        : withOperationName({ ...execution, command, key: undefined, values: new CommandContextValues() }, operationName);
}

function commandSource<S extends z.ZodType, T>(definition: CommandDefinition<S, T>, data: unknown): unknown {
    return definition.commandFactory?.(data as z.output<S>) ?? data;
}

function policiesOf(options: ArcOptions): NonNullable<ArcOptions['authorizationPolicies']> {
    return options.authorizationPolicies ?? {};
}

function runExecution(options: ArcOptions, context: CommandContext, execute: () => Promise<CommandResult>): Promise<CommandResult> {
    return options.commandExecutionRunner ? options.commandExecutionRunner(context, execute) : execute();
}

function executeUnlessAborted(context: CommandContext, options: ArcOptions,
    execute: () => Promise<CommandResult>): Promise<CommandResult> | CommandResult {
    if (context.signal.aborted) return commandFailure(context, context.signal.reason ?? new Error('Command canceled'));
    return runExecution(options, context, execute);
}

function invalidInputResult<S extends z.ZodType, T>(definition: CommandDefinition<S, T>, input: unknown,
    execution: ExecutionContext, error: z.ZodError): CommandResult {
    const findings = malformed(execution);
    const validationResults = hasLocalization(execution)
        ? [describeInvalidInput(findings[0]!, definition.schema, input, error.issues, true)] : findings;
    return commandResult(execution, { validationResults });
}

/** Compile a command into the shared direct and HTTP execution pipeline. */
export function commandOperation<S extends z.ZodType, T>(definition: CommandDefinition<S, T>, route: string,
    options: ArcOptions = {}): Operation {
    const operationName = fullyQualifiedName(definition);
    const invoke = async (input: unknown, execution: ExecutionContext, mode: CommandOperationMode): Promise<CommandResult> => {
        throwIfCanceled(execution, 'Command canceled');
        const allowed = await authorized(definition.authorization, execution, policiesOf(options), definition, input);
        throwIfCanceled(execution, 'Command canceled');
        if (!allowed) return commandResult(execution, { isAuthorized: false });
        const parsed = parseOperationInput(definition.schema, input, execution);
        if (parsed.success) {
            try {
                const permitted = definition.authorize ? await definition.authorize(parsed.data, execution) : true;
                const denied = deniedResult(execution, permitted);
                if (denied) return denied;
            } catch (error) {
                return commandFailure(minimalContextFor(execution, parsed.data, undefined, operationName), error);
            }
        }
        const minimalContext: CommandContext = minimalContextFor(execution, input, options, operationName);
        let context: CommandContext = minimalContext;
        if (parsed.success) {
            try {
                throwIfCanceled(execution, 'Command canceled');
                context = withOperationName(
                    await createCommandContext(commandSource(definition, parsed.data), execution, options), operationName);
                throwIfCanceled(execution, 'Command canceled');
            }
            catch (error) { return commandFailure(minimalContext, error); }
        }
        const authorization = await runCommandFilters(context, options, true);
        if (!authorization.result.isSuccess) return authorization.result;
        if (!parsed.success) {
            return invalidInputResult(definition, input, execution, parsed.error);
        }
        if (!authorization.blocked) {
            const filtered = await runCommandFilters(context, options, false);
            if (!filtered.result.isSuccess) return filtered.result;
        }
        const execute = () => executeCommandOperation(definition, parsed.data, context, options, mode === CommandOperationMode.Validate);
        return executeUnlessAborted(context, options, execute);
    };
    return {
        ...definition, kind: ClientOperationKind.Command, route, fullyQualifiedName: operationName,
        dynamicAuthorization: typeof definition.authorize === 'function',
        inputSchema: definition.wireInputSchema ?? z.toJSONSchema(definition.schema),
        run: (input, execution) => invoke(input, execution, CommandOperationMode.Execute),
        validateCommand: (input, execution) => invoke(input, execution, CommandOperationMode.Validate)
    };
}
