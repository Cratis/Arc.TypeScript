// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import type { AvailabilityCondition, AvailabilityExpression } from './AvailabilityExpression.js';

/** What an expression decides. Only `Available` opens a gate: unknown denies exactly as unavailable does. */
export enum AvailabilityOutcome { Available = 'available', Unavailable = 'unavailable', Unknown = 'unknown' }

/** Why a part is refused. */
export const NotAvailable = 'NotAvailable';
export const Suspended = 'Suspended';

/** The cause of a part the caller's availability overrides switched off. */
export const SwitchedOff = 'Switched off by an availability override';

/** What an audience provider returns when the audiences cannot be decided: every `for` and `not` is unknown. */
export const undecided: unique symbol = Symbol('Arc.availability.undecided');

/** What a value provider returns when the value is absent. */
export const absent: unique symbol = Symbol('Arc.availability.absent');

/** The decision could not be made: a source or a value provider failed, or blocks refer to each other. It is never a denial. */
export class AvailabilityFailure extends Error {
    constructor(message: string, options?: { cause?: unknown }) {
        super(message, options);
        this.name = 'AvailabilityFailure';
    }
}

/** A command or a query, with the gates down its path (outermost first). */
export interface Part {
    readonly name: string;
    readonly kind: 'command' | 'readModel';
    readonly module: string;
    readonly feature: string;
    readonly slice: string;
    readonly gates: readonly AvailabilityExpression[];
    readonly owner?: string;
}

/** A named condition that is decided in code. */
export interface NamedCondition {
    evaluate(read: (path: string) => Promise<unknown>): AvailabilityOutcome | Promise<AvailabilityOutcome>;
}

/** What a decision reads. */
export interface Environment {
    /** Values that always come from the server (`tenant`, `identity`, `arguments`); nothing a provider or an argument says replaces them. */
    readonly ambient: Readonly<Record<string, unknown>>;
    /** The audience names held, or {@link undecided}; throws when they cannot be read. */
    readonly audiences?: () => Promise<readonly string[] | typeof undecided | undefined>;
    /** Providers of further context values by name; each returns the value or {@link absent}, or throws. */
    readonly values?: Readonly<Record<string, (ambient: Readonly<Record<string, unknown>>) => Promise<unknown>>>;
    readonly blocks?: Readonly<Record<string, AvailabilityExpression>>;
    readonly conditions?: Readonly<Record<string, NamedCondition>>;
    readonly suspended?: readonly string[];
    /** What the caller's own overrides switch for a part; decided after suspensions and before every gate. */
    readonly switched?: (part: Part) => 'on' | 'off' | undefined;
}

/** What was decided, and the causes of a closed gate (for logs; never sent to the caller). */
export interface Decision {
    readonly isAvailable: boolean;
    readonly isSuspended: boolean;
    readonly causes: readonly string[];
    /** Undefined when available; `Suspended`, or `NotAvailable` for an unavailable or unknown decision. */
    readonly reason?: string;
}

/** The path of a part: its module, feature and slice that are not empty, then its full name, joined with `/`. */
export function partPath(module: string, feature: string, slice: string, name: string): string {
    return [...[module, feature, slice].filter(_ => _.length > 0), name].join('/');
}

/** Whether a suspended path covers a part: equal, a whole-segment prefix, or the full name of the part. */
export function covers(path: string, partPathValue: string, name: string): boolean {
    return partPathValue === path || partPathValue.startsWith(path + '/') || name === path;
}

/** The module, feature and slice segments of a part, the feature split at its dots; the part paths overrides name. */
export function segmentsOf(part: Pick<Part, 'module' | 'feature' | 'slice'>): readonly string[] {
    return [part.module, ...part.feature.split('.'), part.slice].filter(_ => _.length > 0);
}

/** Whether a `/`-separated part path is, or is an ancestor of, the segments. */
export function isWithin(segments: readonly string[], path: string): boolean {
    const ancestor = path.split('/').filter(_ => _.length > 0);
    return ancestor.length > 0 && ancestor.length <= segments.length && ancestor.every((segment, index) => segments[index] === segment);
}

/** The path of a part. */
export function pathOf(part: Pick<Part, 'module' | 'feature' | 'slice' | 'name'>): string {
    return partPath(part.module, part.feature, part.slice, part.name);
}

/**
 * Decide a part: a suspension first, which nothing overrides; then what the caller's overrides switch; then every gate down
 * the path must hold.
 */
export async function decide(part: Part, environment: Environment): Promise<Decision> {
    const path = pathOf(part);
    const ownerPath = part.owner === undefined ? undefined : partPath(part.module, part.feature, part.slice, part.owner);
    for (const suspended of environment.suspended ?? []) {
        if (covers(suspended, path, part.name) || (part.owner !== undefined && covers(suspended, ownerPath!, part.owner))) {
            return { isAvailable: false, isSuspended: true, causes: [], reason: Suspended };
        }
    }
    switch (environment.switched?.(part)) {
        case 'off': return { isAvailable: false, isSuspended: false, causes: [SwitchedOff], reason: NotAvailable };
        case 'on': return { isAvailable: true, isSuspended: false, causes: [] };
    }
    const [outcome, causes] = await new Evaluation(environment).all(part.gates, []);
    return outcome === AvailabilityOutcome.Available
        ? { isAvailable: true, isSuspended: false, causes: [] }
        : { isAvailable: false, isSuspended: false, causes, reason: NotAvailable };
}

const isNumber = (value: unknown): value is number => typeof value === 'number';
const bool = (holds: boolean): AvailabilityOutcome => holds ? AvailabilityOutcome.Available : AvailabilityOutcome.Unavailable;

const equal = (a: unknown, b: unknown): boolean => isNumber(a) && isNumber(b) ? a === b : typeof a === typeof b && a === b;

function order<T extends number | string>(a: unknown, b: unknown, holds: (x: T, y: T) => boolean): AvailabilityOutcome {
    if ((isNumber(a) && isNumber(b)) || (typeof a === 'string' && typeof b === 'string')) return bool(holds(a as T, b as T));
    // A value that cannot be ordered against the operand cannot open the gate.
    return AvailabilityOutcome.Unknown;
}

function compare(operator: string, value: unknown, operands: readonly unknown[]): AvailabilityOutcome {
    const first = operands.length > 0 ? operands[0] : absent;
    if (operator === 'isTrue') return bool(value === true);
    if (['equal', 'notEqual', 'greaterThan', 'greaterThanOrEqual', 'lessThan', 'lessThanOrEqual'].includes(operator) && first === absent)
        return AvailabilityOutcome.Unknown;
    switch (operator) {
        case 'equal': return bool(equal(value, first));
        case 'notEqual': return bool(!equal(value, first));
        case 'in': return bool(operands.some(_ => equal(value, _)));
        case 'notIn': return bool(!operands.some(_ => equal(value, _)));
        case 'greaterThan': return order(value, first, (a, b) => a > b);
        case 'greaterThanOrEqual': return order(value, first, (a, b) => a >= b);
        case 'lessThan': return order(value, first, (a, b) => a < b);
        case 'lessThanOrEqual': return order(value, first, (a, b) => a <= b);
        default: return AvailabilityOutcome.Unknown;
    }
}

function describe(condition: AvailabilityCondition): string {
    switch (condition.kind) {
        case 'compare': return condition.operator === 'isTrue' ? condition.path : `${condition.path} ${condition.operator} ${condition.operands.join(', ')}`;
        case 'named': return condition.name;
        default: return `${condition.kind}(${condition.items.map(describe).join(', ')})`;
    }
}

function navigate(value: unknown, segments: readonly string[]): unknown {
    let current = value;
    for (const segment of segments) {
        if (current === null || typeof current !== 'object' || Array.isArray(current)) return absent;
        const record = current as Record<string, unknown>;
        if (segment in record) { current = record[segment]; continue; }
        const lowered = segment.toLowerCase();
        const key = Object.keys(record).find(_ => _.toLowerCase() === lowered);
        if (key === undefined) return absent;
        current = record[key];
    }
    return current === undefined || (current === null && segments.length > 0) ? absent : current;
}

type Result = [AvailabilityOutcome, string[]];

class Evaluation {
    #held: ReadonlySet<string> | typeof undecided | undefined;
    readonly #values = new Map<string, unknown>();

    constructor(readonly environment: Environment) {}

    async audiences(): Promise<ReadonlySet<string> | typeof undecided> {
        if (this.#held === undefined) {
            const names = this.environment.audiences === undefined ? [] : await this.environment.audiences();
            this.#held = names === undecided || names === undefined || names === null ? undecided : new Set(names);
        }
        return this.#held;
    }

    read = async (path: string): Promise<unknown> => {
        const trimmed = path.startsWith('$context.') ? path.slice('$context.'.length) : path;
        const [head = '', ...rest] = trimmed.split('.');
        const ambient = this.environment.ambient;
        let value: unknown;
        if (head in ambient) value = ambient[head];
        else if (this.#values.has(head)) value = this.#values.get(head);
        else if (this.environment.values?.[head] !== undefined) {
            try {
                value = await this.environment.values[head]!(ambient);
            } catch (error) {
                if (error instanceof AvailabilityFailure) throw error;
                throw new AvailabilityFailure(`The context value '${head}' could not be read`, { cause: error });
            }
            if (value === null || value === undefined) value = absent;
            this.#values.set(head, value);
        } else return absent;
        return value === absent ? absent : navigate(value, rest);
    };

    async eval(expression: AvailabilityExpression, chain: readonly string[]): Promise<Result> {
        switch (expression.kind) {
            case 'for':
            case 'not': {
                const cause = `${expression.kind} ${expression.audience}`;
                const held = await this.audiences();
                if (held === undecided) return [AvailabilityOutcome.Unknown, [cause]];
                return held.has(expression.audience) === (expression.kind === 'for') ? [AvailabilityOutcome.Available, []] : [AvailabilityOutcome.Unavailable, [cause]];
            }
            case 'when': {
                const outcome = await this.condition(expression.condition);
                return [outcome, outcome === AvailabilityOutcome.Available ? [] : [`when ${describe(expression.condition)}`]];
            }
            case 'with': {
                if (chain.includes(expression.block)) throw new AvailabilityFailure('Blocks refer to each other: ' + [...chain, expression.block].join(' -> '));
                const gate = this.environment.blocks?.[expression.block];
                if (gate === undefined) return [AvailabilityOutcome.Unknown, [`with ${expression.block}`]];
                return this.eval(gate, [...chain, expression.block]);
            }
            case 'all': return this.all(expression.items, chain);
            case 'any': return this.any(expression.items, chain);
            default: return [AvailabilityOutcome.Unknown, [JSON.stringify(expression)]];
        }
    }

    // Unavailable as soon as one is, otherwise unknown when any is. An empty `all` holds.
    async all(items: readonly AvailabilityExpression[], chain: readonly string[]): Promise<Result> {
        let outcome = AvailabilityOutcome.Available;
        const causes: string[] = [];
        for (const item of items) {
            const [result, itemCauses] = await this.eval(item, chain);
            if (result === AvailabilityOutcome.Unavailable) return [result, itemCauses];
            if (result === AvailabilityOutcome.Unknown) { outcome = AvailabilityOutcome.Unknown; causes.push(...itemCauses); }
        }
        return [outcome, causes];
    }

    // Available as soon as one is, otherwise unknown when any is. An empty `any` holds nothing.
    async any(items: readonly AvailabilityExpression[], chain: readonly string[]): Promise<Result> {
        let outcome = AvailabilityOutcome.Unavailable;
        const causes: string[] = [];
        for (const item of items) {
            const [result, itemCauses] = await this.eval(item, chain);
            if (result === AvailabilityOutcome.Available) return [result, []];
            if (result === AvailabilityOutcome.Unknown) outcome = AvailabilityOutcome.Unknown;
            causes.push(...itemCauses);
        }
        return [outcome, causes];
    }

    async condition(condition: AvailabilityCondition): Promise<AvailabilityOutcome> {
        if (condition.kind === 'all' || condition.kind === 'any') {
            const stop = condition.kind === 'all' ? AvailabilityOutcome.Unavailable : AvailabilityOutcome.Available;
            let outcome = condition.kind === 'all' ? AvailabilityOutcome.Available : AvailabilityOutcome.Unavailable;
            for (const item of condition.items) {
                const result = await this.condition(item);
                if (result === stop) return stop;
                if (result === AvailabilityOutcome.Unknown) outcome = AvailabilityOutcome.Unknown;
            }
            return outcome;
        }
        if (condition.kind === 'compare') {
            const value = await this.read(condition.path);
            return value === absent ? AvailabilityOutcome.Unknown : compare(condition.operator, value, condition.operands);
        }
        if (condition.kind !== 'named') return AvailabilityOutcome.Unknown;
        const named = this.environment.conditions?.[condition.name];
        if (named === undefined) return AvailabilityOutcome.Unknown;
        try {
            const result = await named.evaluate(this.read);
            return Object.values(AvailabilityOutcome).includes(result) ? result : AvailabilityOutcome.Unknown;
        } catch (error) {
            if (error instanceof AvailabilityFailure) throw error;
            throw new AvailabilityFailure(`The condition '${condition.name}' failed`, { cause: error });
        }
    }
}
