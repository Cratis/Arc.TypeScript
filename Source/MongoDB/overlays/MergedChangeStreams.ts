// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import type { ChangeStream, ChangeStreamDocument, Document } from 'mongodb';

/** The part of a change stream an observation reads. */
export interface ChangeSource {
    next(): Promise<unknown>;
    tryNext(): Promise<unknown>;
    close(): Promise<void>;
}

/**
 * Reads several change streams as one, for an observation that depends on collections in more than one database, such as
 * a rehearsal's read models and the tombstones in its event store database. A cursor is never asked for its next change
 * while an earlier request is still waiting.
 */
export class MergedChangeStreams implements ChangeSource {
    readonly #waiting = new Map<ChangeStream<Document>, Promise<{ stream: ChangeStream<Document>; change: ChangeStreamDocument<Document> }>>();

    constructor(private readonly streams: readonly ChangeStream<Document>[]) { }

    async next(): Promise<unknown> {
        for (const stream of this.streams) {
            if (this.#waiting.has(stream)) continue;
            const waiting = stream.next().then(change => ({ stream, change }));
            // A request still waiting when the streams close rejects; nobody awaits it any more.
            waiting.catch(() => undefined);
            this.#waiting.set(stream, waiting);
        }
        const { stream, change } = await Promise.race(this.#waiting.values());
        this.#waiting.delete(stream);
        return change;
    }

    async tryNext(): Promise<unknown> {
        for (const stream of this.streams) {
            if (this.#waiting.has(stream)) continue;
            const change = await stream.tryNext();
            if (change) return change;
        }
        return null;
    }

    async close(): Promise<void> {
        await Promise.all(this.streams.map(stream => stream.close()));
    }
}
