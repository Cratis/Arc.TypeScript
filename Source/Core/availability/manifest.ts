// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import type { AvailabilityExpression } from './AvailabilityExpression.js';
import { decide, type Part } from './engine.js';

/** The availability manifest file, format `cratis-availability-manifest` version 1, shared by every Arc implementation. */
export interface AvailabilityManifest {
    readonly format: 'cratis-availability-manifest';
    readonly version: 1;
    readonly origin: string;
    readonly audiences: readonly { readonly name: string; readonly description: string }[];
    readonly blocks: readonly { readonly name: string; readonly description: string; readonly gate: AvailabilityExpression }[];
    readonly conditions: readonly unknown[];
    readonly contextValues: readonly unknown[];
    readonly scopes: readonly unknown[];
    readonly parts: readonly (Part & { readonly kind: 'command' | 'readModel' })[];
    readonly suspendable: readonly unknown[];
}

/** A document that is not a version 1 availability manifest. */
export class ManifestError extends Error {
    constructor(message: string) {
        super(message);
        this.name = 'ManifestError';
    }
}

const lists = ['audiences', 'blocks', 'conditions', 'contextValues', 'scopes', 'parts', 'suspendable'] as const;

/** Read a manifest (JSON text or a parsed object) and check its shape. Throws {@link ManifestError}. */
export function decodeManifest(document: string | object): AvailabilityManifest {
    let parsed: unknown = document;
    if (typeof document === 'string') {
        try { parsed = JSON.parse(document); } catch { throw new ManifestError('The manifest is not JSON.'); }
    }
    const value = parsed as Record<string, unknown> | null;
    if (value === null || typeof value !== 'object' || value.format !== 'cratis-availability-manifest' || value.version !== 1)
        throw new ManifestError('This is not a version 1 availability manifest.');
    if (typeof value.origin !== 'string') throw new ManifestError('The manifest has no origin.');
    for (const key of lists) if (!Array.isArray(value[key])) throw new ManifestError(`The manifest has no ${key}.`);
    return value as unknown as AvailabilityManifest;
}

/** What a manifest decision reads; everything is optional. */
export interface ManifestContext {
    readonly tenant?: string;
    readonly user?: string;
    readonly audiences?: readonly string[];
    readonly suspended?: readonly string[];
    readonly values?: Readonly<Record<string, unknown>>;
    readonly arguments?: unknown;
}

/**
 * Decide the part `name` of a manifest over a context. A part the manifest does not list is available.
 * @returns `available`, and when it is not, the reason: `NotAvailable` or `Suspended`.
 */
export async function decideManifestPart(manifest: AvailabilityManifest, name: string, context: ManifestContext = {}):
    Promise<{ available: boolean; reason?: string }> {
    const entry = manifest.parts.find(_ => _.name === name);
    if (entry === undefined) return { available: true };
    const ambient: Record<string, unknown> = { ...context.values, tenant: context.tenant, identity: { user: context.user, isSystem: false } };
    if (context.arguments !== undefined) ambient.arguments = context.arguments;
    const held = [...context.audiences ?? []];
    const decision = await decide(entry, {
        ambient,
        audiences: async () => held,
        blocks: Object.fromEntries(manifest.blocks.map(_ => [_.name, _.gate])),
        suspended: [...context.suspended ?? []]
    });
    return { available: decision.isAvailable, reason: decision.reason };
}
