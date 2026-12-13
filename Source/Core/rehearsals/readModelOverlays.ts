// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import { AsyncLocalStorage } from 'node:async_hooks';
import type { ExecutionContext } from '../execution/ExecutionContext.js';
import { requestContext } from '../execution/RequestContextStore.js';
import { ReadModelOverlay } from './ReadModelOverlay.js';

const entered = new AsyncLocalStorage<ReadModelOverlay>();

/**
 * The overlay the read models of the current work are read through: the one entered with {@link enterReadModelOverlay},
 * otherwise that of the rehearsal the work runs in, otherwise production.
 * @param context - The execution context the work runs in; defaults to the current request's.
 */
export function currentReadModelOverlay(context?: ExecutionContext): ReadModelOverlay {
    const overlay = entered.getStore();
    if (overlay) return overlay;
    const rehearsal = (context ?? requestContext.getStore())?.rehearsal?.rehearsal;
    return rehearsal === undefined ? ReadModelOverlay.production : ReadModelOverlay.forRehearsal(rehearsal.name);
}

/**
 * Read read models through an overlay, for instance that of a branch, for everything the work does until it completes.
 * Arc's read model stores read through it: a MongoDB collection, MongoDB read models and Drizzle read models.
 * @param overlay - The overlay to read through.
 * @param work - The work; what it starts, awaited or not, reads through the overlay.
 * @returns What the work returns.
 */
export function enterReadModelOverlay<T>(overlay: ReadModelOverlay, work: () => T): T {
    return entered.run(overlay, work);
}
