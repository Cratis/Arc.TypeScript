// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import { AsyncLocalStorage } from 'node:async_hooks';
import type { IEventStore } from '@cratis/chronicle';
import type { IBranch } from '@cratis/chronicle/branches';

/** A branch the work has entered, with the event store as seen from within it. */
export interface EnteredBranch {
    readonly branch: IBranch;
    readonly store: IEventStore;
}

const entered = new AsyncLocalStorage<EnteredBranch>();

/** @internal The branch the current work has entered, if any. */
export function currentEnteredBranch(): EnteredBranch | undefined {
    return entered.getStore();
}

/** @internal Run work in a branch: Arc's Chronicle services use the branch's event store until the work completes. */
export function runInBranch<T>(branch: EnteredBranch, work: () => T): T {
    return entered.run(branch, work);
}
