// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.

/** A condition over the context, as the availability manifest writes it. */
export type AvailabilityCondition =
    | { readonly kind: 'compare'; readonly path: string; readonly operator: ComparisonOperator; readonly operands: readonly unknown[] }
    | { readonly kind: 'named'; readonly name: string }
    | { readonly kind: 'all' | 'any'; readonly items: readonly AvailabilityCondition[] };

/** The operators of a comparison. */
export type ComparisonOperator = 'equal' | 'notEqual' | 'in' | 'notIn' | 'greaterThan' | 'greaterThanOrEqual'
    | 'lessThan' | 'lessThanOrEqual' | 'isTrue';

/** One gate, as the availability manifest writes it: audiences, conditions, named blocks, and their combinations. */
export type AvailabilityExpression =
    | { readonly kind: 'for' | 'not'; readonly audience: string }
    | { readonly kind: 'when'; readonly condition: AvailabilityCondition }
    | { readonly kind: 'with'; readonly block: string }
    | { readonly kind: 'all' | 'any'; readonly items: readonly AvailabilityExpression[] };

/** Gates a part to the audiences given; holding any one of them opens the gate. */
export function availableFor(...audiences: string[]): AvailabilityExpression {
    const items = audiences.map((audience): AvailabilityExpression => ({ kind: 'for', audience }));
    return items.length === 1 ? items[0]! : { kind: 'any', items };
}

/** Gates a part to those who do not hold the audience. */
export function availableNot(audience: string): AvailabilityExpression {
    return { kind: 'not', audience };
}

/** Gates a part on a named block of the availability definition. */
export function availableWith(block: string): AvailabilityExpression {
    return { kind: 'with', block };
}

/** Gates a part on a condition over the context, such as `arguments.vesselId` or `tenant`. */
export function availableWhen(path: string, operator: ComparisonOperator, ...operands: unknown[]): AvailabilityExpression {
    return { kind: 'when', condition: { kind: 'compare', path, operator, operands } };
}

/** Every one of the expressions has to hold. */
export function allOf(...items: AvailabilityExpression[]): AvailabilityExpression {
    return { kind: 'all', items };
}

/** At least one of the expressions has to hold. */
export function anyOf(...items: AvailabilityExpression[]): AvailabilityExpression {
    return { kind: 'any', items };
}
