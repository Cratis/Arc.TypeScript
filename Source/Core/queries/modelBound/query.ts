// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import { containsMarker } from '../callerIdentity.js';
import { memberMetadata } from '../../reflection/memberMetadata.js';
import type { ClassType } from '../../reflection/ClassType.js';
import type { MethodDecorator } from '../../reflection/MethodDecorator.js';
import type { Parameter } from './Parameter.js';
import type { ParameterValues } from './ParameterValues.js';
import type { QueryHttpMethod } from './QueryHttpMethod.js';

const optionKeys = ['observable', 'argumentsModel', 'httpMethod', 'treatWarningsAsErrors'];
const parameterKinds = ['argument', 'service', 'options', 'callerIdentity'];

/** A caller-identity marker is only valid as a top-level parameter; anywhere else it would be silently ignored, which fails open. */
function assertSupportedPlacement(options: object, parameters: readonly Parameter[]): void {
    const unknown = Object.keys(options).filter(key => !optionKeys.includes(key));
    if (unknown.some(key => containsMarker((options as Record<string, unknown>)[key])) || containsMarker(options))
        throw new Error('A callerIdentity marker is only supported as a top-level @query parameter, not inside options');
    if (unknown.length) throw new Error(`Unsupported @query option ${unknown.join(', ')}`);
    for (const parameter of parameters) {
        const kind = (parameter as { kind?: unknown } | null)?.kind;
        if (typeof kind !== 'string' || !parameterKinds.includes(kind)) {
            throw new Error(containsMarker(parameter) ? 'A callerIdentity marker is only supported as a top-level @query parameter'
                : 'Unsupported @query parameter declaration');
        }
        if (kind !== 'callerIdentity' && Object.values(parameter).some(item => containsMarker(item)))
            throw new Error('A callerIdentity marker is only supported as a top-level @query parameter, not inside another parameter');
    }
}

/** Mark a public static read-model method as a query. */
export function query(): MethodDecorator<[], false, true>;
export function query<const Parameters extends readonly Parameter[]>(
    ...parameters: Parameters): MethodDecorator<ParameterValues<Parameters>>;
export function query<const Parameters extends readonly Parameter[]>(
    options: { observable?: boolean; argumentsModel?: ClassType; httpMethod?: QueryHttpMethod; treatWarningsAsErrors?: boolean },
    ...parameters: Parameters): MethodDecorator<ParameterValues<Parameters>>;
export function query(...declarations: readonly (Parameter | {
    observable?: boolean; argumentsModel?: ClassType; httpMethod?: QueryHttpMethod; treatWarningsAsErrors?: boolean
})[]): MethodDecorator<readonly unknown[]> {
    const first = declarations[0];
    const options = first && !('kind' in first) ? first : {};
    const parameters = first && !('kind' in first) ? declarations.slice(1) as Parameter[] : declarations as Parameter[];
    assertSupportedPlacement(options, parameters);
    return ((target: object, nameOrContext: string | symbol | ClassMethodDecoratorContext) => {
        const standard = typeof nameOrContext === 'object';
        const name = standard ? nameOrContext.name : nameOrContext;
        if (typeof name !== 'string' || standard && (nameOrContext.kind !== 'method' || nameOrContext.private || !nameOrContext.static))
            throw new Error('@query requires a public static method');
        const data = memberMetadata(target, name, standard ? nameOrContext : undefined);
        data.queryMethods = new Map(data.queryMethods);
        if (data.queryMethods.has(name)) throw new Error(`Duplicate query: ${name}`);
        data.queryMethods.set(name, {
            parameters: parameters.length ? parameters : undefined,
            observable: options.observable === true, observableExplicit: Object.hasOwn(options, 'observable'), argumentsModel: options.argumentsModel
        });
    }) as MethodDecorator<readonly unknown[]>;
}
