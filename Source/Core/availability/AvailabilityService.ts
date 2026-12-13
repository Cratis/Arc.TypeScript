// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import type { ExecutionContext } from '../execution/ExecutionContext.js';
import type { Operation } from '../http/Operation.js';
import type { AvailabilityExpression } from './AvailabilityExpression.js';
import { productionRehearsalContext, type RehearsalContext } from '../rehearsals/RehearsalContext.js';
import { absent, AvailabilityFailure, decide, isWithin, segmentsOf, undecided, type Decision, type Environment, type NamedCondition, type Part } from './engine.js';
import { createAvailabilityOverrideManifest, type AvailabilityOverrideManifest } from './AvailabilityOverrideManifest.js';
import type { AvailabilityOverrides } from './AvailabilityOverrides.js';
import { renderAvailabilityTree } from './tree.js';
import type { AudienceSource, ChangeSource, SuspensionSource } from './sources.js';

/** What the application declares about availability, apart from the gates on its commands and queries. */
export interface AvailabilityDefinition {
    /** The audiences the application knows. */
    readonly audiences?: readonly { readonly name: string; readonly description?: string }[];
    /** Reusable gates, used with `availableWith(name)`. */
    readonly blocks?: Readonly<Record<string, AvailabilityExpression>>;
    /** Gates for every part whose namespace is or starts with the namespace. */
    readonly scopes?: readonly { readonly namespace: string; readonly gate: AvailabilityExpression }[];
    /** Named conditions decided in code. */
    readonly conditions?: Readonly<Record<string, NamedCondition>>;
    /** Providers of further context values by name, for conditions that read `name.path`. */
    readonly values?: Readonly<Record<string, (ambient: Readonly<Record<string, unknown>>) => Promise<unknown> | unknown>>;
}

/** Turns availability on. An application that does not configure it has everything available. */
export interface AvailabilityOptions {
    readonly definition?: AvailabilityDefinition;
    /** Who holds which audience; usually also a {@link ChangeSource} so open observers decide again. */
    readonly audienceSource?: AudienceSource;
    readonly suspensionSource?: SuspensionSource;
    /** Leading namespace segments left out of the module, feature and slice; defaults to the segments skipped for routes. */
    readonly segmentsToSkip?: number;
}

/** A command or read model that is not available to the caller, as clients know it. */
export interface UnavailablePart {
    readonly name: string;
    readonly module: string;
    readonly feature: string;
    readonly slice: string;
    readonly reason: string;
}

/** The module, feature (dotted for sub-features) and slice of a namespace. */
export function sliceLocation(namespace: string | undefined, segmentsToSkip: number): { module: string; feature: string; slice: string } {
    const parts = (namespace ? namespace.split('.') : []).slice(segmentsToSkip);
    if (parts.length === 0) return { module: '', feature: '', slice: '' };
    if (parts.length === 1) return { module: '', feature: '', slice: parts[0]! };
    if (parts.length === 2) return { module: '', feature: parts[0]!, slice: parts[1]! };
    return { module: parts[0]!, feature: parts.slice(1, -1).join('.'), slice: parts.at(-1)! };
}

/** What the overrides switch for a part: off wins over on, and a path covers everything beneath it. */
function switchOf(overrides: AvailabilityOverrides): (part: Part) => 'on' | 'off' | undefined {
    return part => {
        if (overrides.enabledPaths.length === 0 && overrides.disabledPaths.length === 0) return undefined;
        const segments = segmentsOf(part);
        if (overrides.disabledPaths.some(path => isWithin(segments, path))) return 'off';
        return overrides.enabledPaths.some(path => isWithin(segments, path)) ? 'on' : undefined;
    };
}

/** Decides every command and query of a server over the caller; one gate, run before everything else. */
export class AvailabilityService {
    readonly parts: readonly Part[];
    readonly #byOperation = new Map<string, Part>();
    #overrideManifest: Promise<AvailabilityOverrideManifest> | undefined;

    constructor(readonly options: AvailabilityOptions, operations: readonly Operation[], segmentsToSkip: number) {
        const definition = options.definition ?? {};
        const skip = options.segmentsToSkip ?? segmentsToSkip;
        const parts: Part[] = [];
        for (const operation of operations.filter(_ => !_.internal)) {
            const namespace = operation.namespace ?? '';
            const scopes = [...definition.scopes ?? []]
                .filter(_ => namespace === _.namespace || namespace.startsWith(_.namespace + '.'))
                .sort((a, b) => a.namespace.length - b.namespace.length || a.namespace.localeCompare(b.namespace))
                .map(_ => _.gate);
            const own = operation.availability === undefined ? [] : Array.isArray(operation.availability) ? operation.availability : [operation.availability];
            const part: Part = { name: operation.fullyQualifiedName, kind: operation.kind === 'command' ? 'command' : 'readModel',
                ...sliceLocation(namespace, skip), gates: [...scopes, ...own] };
            parts.push(part);
            this.#byOperation.set(operation.fullyQualifiedName, part);
        }
        this.parts = parts.sort((a, b) => a.name.localeCompare(b.name));
    }

    /** The part of an operation. */
    partOf(operation: Operation): Part | undefined {
        return this.#byOperation.get(operation.fullyQualifiedName);
    }

    /** Decide a part for the caller, over the arguments it is asked with. Throws {@link AvailabilityFailure} when it cannot be decided. */
    async decide(context: ExecutionContext, part: Part, args?: unknown): Promise<Decision> {
        const layers = context.rehearsal ?? productionRehearsalContext;
        const suspended = this.options.suspensionSource === undefined ? [] : await this.options.suspensionSource.suspended();
        return this.#decide(part, this.#environment(context, layers, [...suspended, ...layers.rehearsal?.suspends ?? []], args));
    }

    /**
     * Whether every gate holds for a caller, with its production audiences only: the tenant, user and system grants, never a
     * rehearsal's preset or overrides. Used to decide who a rehearsal is available for; suspensions do not apply to it.
     * @returns false when a gate does not hold or cannot be decided.
     */
    async isAvailableTo(caller: Pick<ExecutionContext, 'principal' | 'tenantId'>, gates: readonly AvailabilityExpression[]): Promise<boolean> {
        const part: Part = { name: '', kind: 'command', module: '', feature: '', slice: '', gates };
        try {
            return (await this.#decide(part, this.#environment(caller, productionRehearsalContext, []))).isAvailable;
        } catch { return false; }
    }

    #environment(context: Pick<ExecutionContext, 'principal' | 'tenantId'>, layers: RehearsalContext, suspended: readonly string[], args?: unknown): Environment {
        const { definition = {}, audienceSource } = this.options;
        const subject = { tenant: context.tenantId, user: context.principal?.id };
        const ambient: Record<string, unknown> = { tenant: context.tenantId ?? absent,
            identity: { user: context.principal?.id, isSystem: false } };
        if (args !== undefined) ambient.arguments = args;
        return {
            ambient,
            audiences: async () => this.#layered(layers, audienceSource === undefined ? [] : await audienceSource.grants(subject)),
            values: Object.fromEntries(Object.entries(definition.values ?? {}).map(([name, provider]) =>
                [name, async (ambientValues: Readonly<Record<string, unknown>>) => provider(ambientValues)])),
            blocks: definition.blocks,
            conditions: definition.conditions,
            suspended,
            switched: switchOf(layers.overrides)
        };
    }

    async #decide(part: Part, environment: Environment): Promise<Decision> {
        try {
            return await decide(part, environment);
        } catch (error) {
            throw error instanceof AvailabilityFailure ? error : new AvailabilityFailure('The availability could not be decided', { cause: error });
        }
    }

    /** The audiences the application declares; only these can be granted by a rehearsal or switched by an override. */
    get declaredAudiences(): readonly { readonly name: string; readonly description?: string }[] {
        return this.options.definition?.audiences ?? [];
    }

    /** The entries availability overrides are encoded against: the declared audiences and every module, feature and slice path. */
    overrideManifest(): Promise<AvailabilityOverrideManifest> {
        this.#overrideManifest ??= createAvailabilityOverrideManifest(this.declaredAudiences.map(_ => _.name),
            this.parts.flatMap(part => segmentsOf(part).map((_, index, segments) => segments.slice(0, index + 1).join('/'))));
        return this.#overrideManifest;
    }

    /** The parts that are not available to the caller; one part, with its data, when `part` is given. */
    async unavailable(context: ExecutionContext, question: { part?: string; arguments?: unknown } = {}): Promise<UnavailablePart[]> {
        const unavailable: UnavailablePart[] = [];
        for (const part of this.parts.filter(_ => question.part === undefined || _.name === question.part)) {
            const decision = await this.decide(context, part, question.arguments);
            if (!decision.isAvailable) unavailable.push({ name: part.name, module: part.module, feature: part.feature, slice: part.slice, reason: decision.reason! });
        }
        return unavailable;
    }

    /** The availability tree of the application as a TypeScript module, for clients to navigate; see {@link renderAvailabilityTree}. */
    tree(): string {
        return renderAvailabilityTree(this.parts);
    }

    // The real grants, then the rehearsal preset, then the caller's overrides; nothing is layered over undecided audiences.
    #layered(context: RehearsalContext, held: readonly string[] | typeof undecided | undefined): readonly string[] | typeof undecided | undefined {
        if (!Array.isArray(held)) return held;
        const declared = new Set(this.declaredAudiences.map(_ => _.name));
        const audiences = new Set([...held, ...(context.rehearsal?.grants ?? []).filter(_ => declared.has(_)), ...context.overrides.enabledAudiences]);
        for (const audience of context.overrides.disabledAudiences) audiences.delete(audience);
        return [...audiences];
    }

    /** Tell when audiences or suspensions change, so open observers decide again. */
    onChanged(listener: () => void): () => void {
        const sources = [...new Set([this.options.audienceSource, this.options.suspensionSource])]
            .filter((_): _ is NonNullable<typeof _> & ChangeSource => _ !== undefined && typeof (_ as Partial<ChangeSource>).onChanged === 'function');
        const stops = sources.map(_ => _.onChanged(listener));
        return () => stops.forEach(stop => stop());
    }
}
