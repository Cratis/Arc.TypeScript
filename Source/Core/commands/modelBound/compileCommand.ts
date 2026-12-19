// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import { z } from 'zod';
import { Fields } from '@cratis/fundamentals';
import type { CommandContext } from '../CommandContext.js';
import { keyFieldFor } from '../../reflection/key.js';
import type { CommandDefinition } from '../CommandDefinition.js';
import { isOutcome } from '../Outcome.js';
import { reflectedParameters } from '../../reflection/reflectedParameters.js';
import { commandServiceTokens, resolveCommandArguments } from './commandContextArgument.js';
import { encodeCommandResponse } from './encodeCommandResponse.js';
import { providedType } from './provided.js';
import { ownMetadata } from '../../reflection/ownMetadata.js';
import { validateGeneratedReturn } from '../../reflection/validateGeneratedReturn.js';
import type { ClassType } from '../../reflection/ClassType.js';
import type { WireType } from '../../reflection/WireType.js';
import { decode, objectSchema } from '../../reflection/wireSchema.js';
import type { ModelGraphValidator } from '../../validation/ModelGraphValidator.js';
import { withCommandValidationContext } from '../../validation/readModelForValidation.js';
import { throwIfCanceled } from '../../execution/throwIfCanceled.js';
import type { CompiledCommand } from './CompiledCommand.js';
type Metadata = ReturnType<typeof ownMetadata>;
type Prototype = { handle?: (...parameters: unknown[]) => unknown; provide?: (...parameters: unknown[]) => unknown };
type Tokens = NonNullable<ReturnType<NonNullable<Metadata['injected']>['get']>>;

const unbound = (type: ClassType, method: string): string =>
    `Unbound ${method} parameters on ${type.name}.${method}; use builder.useGeneratedMetadata(metadata) or @inject(...); default and rest parameters require explicit binding`;

/** Whether an injected method has no explicit tokens and must be reflected for its declared parameters. */
function needsReflection(metadata: Metadata, method: string, tokens: Tokens, count: number): boolean {
    return !!metadata.injected?.has(method) && !tokens.length && !!count;
}

function assertKeyField(type: ClassType): void {
    const keyField = keyFieldFor(type);
    if (keyField && !Fields.getFieldsForType(type as never).some((field: { name: string }) => field.name === keyField))
        throw new Error(`@key on ${type.name}.${keyField} requires @field`);
}

function handleParameterCount(type: ClassType, metadata: Metadata, prototype: Prototype, providerSuppliesFirst: boolean): number {
    const count = metadata.handleParameters ?? prototype.handle!.length - Number(providerSuppliesFirst);
    if (count < 0) throw new Error(`Invalid handle parameters on ${type.name}`);
    return count;
}

function isTypedPreparation(type: ClassType, tokens: Tokens, hasProvider: boolean): boolean {
    const typedPreparation = tokens.some(token => !!providedType(token));
    if (typedPreparation && !hasProvider) throw new Error(`Command ${type.name} uses provided() without provide()`);
    return typedPreparation;
}

function bindHandleTokens(type: ClassType, metadata: Metadata, prototype: Prototype, hasProvider: boolean): { tokens: Tokens; typedPreparation: boolean } {
    let tokens = metadata.injected?.get('handle') ?? [];
    const typedPreparation = isTypedPreparation(type, tokens, hasProvider);
    const count = handleParameterCount(type, metadata, prototype, hasProvider && !typedPreparation);
    if (needsReflection(metadata, 'handle', tokens, count)) {
        tokens = reflectedParameters(type.prototype, 'handle', count, Number(hasProvider));
    }
    if (tokens.length !== count) throw new Error(unbound(type, 'handle'));
    return { tokens, typedPreparation };
}

function bindProvideTokens(type: ClassType, metadata: Metadata, prototype: Prototype, hasProvider: boolean): Tokens {
    const provideCount = metadata.provideParameters ?? (hasProvider ? prototype.provide!.length : 0);
    let provideTokens = metadata.injected?.get('provide') ?? [];
    if (hasProvider && needsReflection(metadata, 'provide', provideTokens, provideCount))
        provideTokens = reflectedParameters(type.prototype, 'provide', provideCount, 0);
    if (provideTokens.length !== provideCount) throw new Error(unbound(type, 'provide'));
    return provideTokens;
}

type Definition = CommandDefinition<ReturnType<typeof objectSchema>, unknown>;

function prepared(instance: object, value: unknown): unknown {
    if (isOutcome(value)) return value.kind === 'response' ? { instance, value: value.value } : value;
    return { instance, value };
}

type Preparation = { instance: { handle(...parameters: unknown[]): unknown }; value: unknown };

function handleInstance(hasProvider: boolean, preparation: Preparation | undefined, context: unknown): Preparation['instance'] {
    return hasProvider ? preparation!.instance : (context as CommandContext).command as Preparation['instance'];
}

function provideHandler(provideTokens: Tokens): NonNullable<Definition['provide']> {
    return async (_input, context) => {
        const instance = (context as CommandContext).command as { provide(...parameters: unknown[]): unknown };
        const arguments_ = await resolveCommandArguments(provideTokens, context as CommandContext);
        throwIfCanceled(context, 'Command canceled');
        const value = await instance.provide(...arguments_);
        return prepared(instance, value);
    };
}

function handleHandler(type: ClassType, metadata: Metadata, tokens: Tokens, hasProvider: boolean, typedPreparation: boolean): Definition['handle'] {
    return async (_input, context, provided) => {
        const preparation = provided as Preparation | undefined;
        const instance = handleInstance(hasProvider, preparation, context);
        const services = await resolveCommandArguments(tokens, context as CommandContext, preparation?.value);
        throwIfCanceled(context, 'Command canceled');
        const result = await instance.handle(...(hasProvider && !typedPreparation ? [preparation!.value] : []), ...services);
        if (!isOutcome(result)) validateGeneratedReturn(`${type.name}.handle`, metadata.handleValueResult ?? metadata.handleResult, result);
        return result;
    };
}

/** Compile a decorated command onto the existing Arc command pipeline. */
export function compileCommand(type: ClassType, namespace: string, graph?: ModelGraphValidator): CompiledCommand {
    const metadata = ownMetadata(type);
    if (!metadata.command) throw new Error(`Not an Arc command: ${type.name}`);
    const prototype = type.prototype as Prototype;
    if (typeof prototype.handle !== 'function') throw new Error(`Command ${type.name} requires handle()`);
    assertKeyField(type);
    const hasProvider = typeof prototype.provide === 'function';
    const { tokens, typedPreparation } = bindHandleTokens(type, metadata, prototype, hasProvider);
    const provideTokens = bindProvideTokens(type, metadata, prototype, hasProvider);
    const schema = objectSchema(type as WireType);
    const definition: CommandDefinition<typeof schema, unknown> = {
        name: type.name, namespace: metadata.namespace ?? namespace, path: metadata.path, schema,
        summary: metadata.summary, generatedReturn: metadata.handleResult,
        commandFactory: input => decode(type as WireType, input),
        authorization: metadata.authorization, availability: metadata.availability, wireInputSchema: z.toJSONSchema(schema, { io: 'input' }),
        handlerDependencies: commandServiceTokens([...tokens, ...provideTokens]),
        validate: graph ? async (input, context) =>
            withCommandValidationContext(context as CommandContext, () =>
                graph.validate(decode(type as WireType, input), context.signal, '', context.correlationId)) : undefined,
        provide: hasProvider ? provideHandler(provideTokens) : undefined,
        encodeResponse: encodeCommandResponse,
        handle: handleHandler(type, metadata, tokens, hasProvider, typedPreparation)
    };
    return { definition, dependencies: commandServiceTokens([...tokens, ...provideTokens]) };
}
