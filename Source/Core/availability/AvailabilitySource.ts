// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import type { ExecutionContext } from '../execution/ExecutionContext.js';
import type { ObservableObserver } from '../queries/observable/ObservableObserver.js';
import type { AvailabilityService, UnavailablePart } from './AvailabilityService.js';

/** What the `/.cratis/availability` observable emits: what is not available to the caller. */
export interface AvailableParts {
    readonly unavailable: readonly UnavailablePart[];
}

/** Emits what is not available to one caller: the current decision first, and again each time it changes and is different. */
export class AvailabilitySource {
    constructor(readonly service: AvailabilityService, readonly context: ExecutionContext,
        readonly question: { part?: string; arguments?: unknown } = {}) {}

    async current(): Promise<{ hasValue: true; value: AvailableParts }> {
        return { hasValue: true, value: { unavailable: await this.service.unavailable(this.context, this.question) } };
    }

    subscribe(observer: ObservableObserver<AvailableParts>): { unsubscribe(): void } {
        let closed = false;
        let last: string | undefined;
        let pending = Promise.resolve();
        const send = (): void => {
            // Decisions are made one after another, so a burst of changes cannot deliver an older answer last.
            pending = pending.then(async () => {
                if (closed) return;
                try {
                    const value = { unavailable: await this.service.unavailable(this.context, this.question) };
                    const serialized = JSON.stringify(value);
                    if (closed || serialized === last) return;
                    last = serialized;
                    observer.next(value);
                } catch {
                    // A decision that cannot be made is not a list: clients keep what they last knew.
                }
            });
        };
        const stop = this.service.onChanged(send);
        send();
        return { unsubscribe(): void { closed = true; stop(); } };
    }
}
