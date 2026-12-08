// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import type { ClassType } from '../reflection/ClassType.js';
import { metadataFor } from '../reflection/metadataFor.js';
import { allOf, availableFor, availableNot, availableWhen, availableWith, type AvailabilityExpression, type ComparisonOperator } from './AvailabilityExpression.js';

/** A class decorator that gates a command or read model on availability. */
export type AvailableDecorator = (target: ClassType, context?: ClassDecoratorContext) => void;

function declare(expression: AvailabilityExpression): AvailableDecorator {
    return target => {
        const metadata = metadataFor(target);
        metadata.availability = [...metadata.availability ?? [], expression];
    };
}

/** Gate a command or read model to the audiences given: holding any one of them opens it. Stacked declarations all have to hold. */
export const available = {
    /** For the audiences: holding any one opens the gate. */
    audience: (...audiences: string[]): AvailableDecorator => declare(availableFor(...audiences)),
    /** Not for those who hold the audience. */
    not: (audience: string): AvailableDecorator => declare(availableNot(audience)),
    /** With a named block of the availability definition. */
    block: (block: string): AvailableDecorator => declare(availableWith(block)),
    /** When a condition over the context holds, such as `arguments.vesselId`. */
    when: (path: string, operator: ComparisonOperator, ...operands: unknown[]): AvailableDecorator => declare(availableWhen(path, operator, ...operands)),
    /** Every one of the expressions has to hold. */
    all: (...items: AvailabilityExpression[]): AvailableDecorator => declare(allOf(...items))
} as const;
