// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import { currentReadModelOverlay, QueryPagingRequired, queryPage, SortDirection } from '@cratis/arc.core';
import type { ExecutionContext, QueryOptions, QueryPage, ReadModelOverlay } from '@cratis/arc.core';
import type { Collection, Db, Document, Filter, FindOptions, Timestamp } from 'mongodb';
import { MergedChangeStreams, type ChangeSource } from './overlays/MergedChangeStreams.js';
import { MongoReadModelOverlay, queryStages } from './overlays/MongoReadModelOverlay.js';
import { defaultMongoNamingPolicy } from './MongoNamingPolicy.js';
import type { MongoCollectionOptions } from './MongoCollectionOptions.js';
import { MongoDocumentCodec } from './MongoDocumentCodec.js';
import { MongoObservation } from './MongoObservation.js';
import { MongoObservable } from './MongoObservable.js';
import { retryRead } from './retryRead.js';

const aggregateOptions = (options: Pick<FindOptions, 'collation' | 'maxTimeMS' | 'comment'> | undefined, signal: AbortSignal) =>
    ({ signal, ...options?.collation ? { collation: options.collation } : {}, ...options?.maxTimeMS ? { maxTimeMS: options.maxTimeMS } : {},
        ...options?.comment !== undefined ? { comment: options.comment } : {} });

/**
 * Tenant-bound model collection. The underlying driver collection remains available for writes. Work in a rehearsal, or in
 * an overlay entered with `enterReadModelOverlay` such as a branch's, reads its read models on top of production's, through
 * {@link MongoReadModelOverlay}; the overlay is that of the work each read runs in.
 */
export class MongoCollection<T extends object> {
    readonly #observations = new Set<MongoObservation<unknown>>();
    readonly codec: MongoDocumentCodec<T>;
    readonly #maxObservableItems: number;
    readonly #maxPageSize: number;
    readonly #eventStoreDatabase: (namespace: string) => string | undefined;
    #overlay?: MongoReadModelOverlay;
    constructor(readonly native: Collection<Document>, private readonly database: Db, type: new () => T,
        private readonly context: ExecutionContext, options: MongoCollectionOptions = {}) {
        this.#eventStoreDatabase = options.eventStoreDatabase ?? (() => undefined);
        this.#maxObservableItems = options.maxObservableItems ?? 1000;
        this.#maxPageSize = options.maxPageSize ?? 100;
        this.codec = new MongoDocumentCodec(type, options.ignoreConventions, options.namingPolicy ?? defaultMongoNamingPolicy);
        if (!Number.isSafeInteger(this.#maxObservableItems) || this.#maxObservableItems <= 0 || this.#maxObservableItems > 10000)
            throw new RangeError('maxObservableItems must be between 1 and 10000');
        if (!Number.isSafeInteger(this.#maxPageSize) || this.#maxPageSize <= 0 || this.#maxPageSize > 10000)
            throw new RangeError('maxPageSize must be between 1 and 10000');
    }
    /** The overlay the current work reads through, on top of production; undefined in production. */
    get overlay(): MongoReadModelOverlay | undefined { return this.overlayOf(currentReadModelOverlay(this.context)); }

    private overlayOf(overlay: ReadModelOverlay): MongoReadModelOverlay | undefined {
        if (overlay.isProduction) return undefined;
        if (!this.#overlay?.overlay.equals(overlay))
            this.#overlay = MongoReadModelOverlay.for(this.context, this.native, this.database.client, { eventStoreDatabase: this.#eventStoreDatabase }, overlay);
        return this.#overlay;
    }

    /** Find models matching an application-owned filter. */
    async find(filter: Filter<Document> = {}, options?: FindOptions): Promise<T[]> {
        const overlay = this.overlay;
        const documents = await retryRead(() => overlay ? overlay.aggregate(queryStages(filter, options), aggregateOptions(options, this.context.signal))
            : this.native.find(filter, { ...options, signal: this.context.signal }).toArray(), this.context.signal);
        return documents.map(document => this.codec.deserialize(document));
    }
    /** Read a model by its declared key. */
    async findById(id: unknown): Promise<T | null> {
        const document = await this.#findOne({ _id: this.codec.id(id) } as Filter<Document>);
        return document ? this.codec.deserialize(document) : null;
    }
    async #findOne(filter: Filter<Document>, overlay = this.overlay): Promise<Document | null> {
        return retryRead(() => overlay
            ? overlay.aggregate([{ $match: filter }, { $limit: 1 }], { signal: this.context.signal }).then(documents => documents[0] ?? null)
            : this.native.findOne(filter, { signal: this.context.signal }), this.context.signal);
    }
    /** Count and page in MongoDB, using only fields declared in the model for client sorting. */
    async queryPage(filter: Filter<Document>, options: QueryOptions,
        findOptions?: Omit<FindOptions, 'sort' | 'skip' | 'limit'> & { sort?: Readonly<Record<string, 1 | -1>> }): Promise<QueryPage<T>> {
        const { page, pageSize } = options.paging ?? { page: 0, pageSize: this.#maxPageSize };
        if (!Number.isSafeInteger(page) || page < 0 || !Number.isSafeInteger(pageSize) || pageSize <= 0 ||
            !Number.isSafeInteger(page * pageSize)) throw new RangeError('Invalid MongoDB page');
        if (pageSize > this.#maxPageSize) throw new QueryPagingRequired(this.#maxPageSize);
        const sorting = options.sorting;
        if (sorting && sorting.direction !== SortDirection.Ascending && sorting.direction !== SortDirection.Descending)
            throw new TypeError('MongoDB sorting direction must be asc or desc');
        const field = sorting ? this.codec.fieldName(sorting.field) : undefined;
        const sort = field && sorting ? { [field]: sorting.direction === SortDirection.Ascending ? 1 as const : -1 as const,
            ...Object.fromEntries(Object.entries(findOptions?.sort ?? {}).filter(([name]) => name !== field)),
            ...(field === '_id' ? {} : { _id: 1 as const }) } :
            { ...findOptions?.sort, ...(!findOptions?.sort || !Object.hasOwn(findOptions.sort, '_id') ? { _id: 1 as const } : {}) };
        const overlay = this.overlay;
        const total = await retryRead(() => overlay
            ? overlay.aggregate([{ $match: filter }, { $count: 'total' }], aggregateOptions(findOptions, this.context.signal))
                .then(counted => Number(counted[0]?.total ?? 0))
            : this.native.countDocuments(filter, { collation: findOptions?.collation,
                session: findOptions?.session, signal: this.context.signal } as Parameters<typeof this.native.countDocuments>[1]),
        this.context.signal);
        if (!options.paging && total > this.#maxPageSize) throw new QueryPagingRequired(this.#maxPageSize, true);
        const documents = await retryRead(() => overlay
            ? overlay.aggregate(queryStages(filter, { ...findOptions, sort, skip: page * pageSize, limit: pageSize }),
                aggregateOptions(findOptions, this.context.signal))
            : this.native.find(filter, { ...findOptions, sort, signal: this.context.signal })
                .skip(page * pageSize).limit(pageSize).toArray(), this.context.signal);
        return queryPage(documents.map(document => this.codec.deserialize(document)), total, sorting);
    }
    /**
     * Read a bounded snapshot for joined observation.
     * @param overlay - The overlay to read through; defaults to that of the current work.
     */
    async readForObservation(filter: Filter<Document> = {}, overlay: MongoReadModelOverlay | undefined = this.overlay): Promise<T[]> {
        if (this.context.signal.aborted) throw new DOMException('Aborted', 'AbortError');
        const documents = await retryRead(() => overlay
            ? overlay.aggregate([{ $match: filter }, { $limit: this.#maxObservableItems + 1 }], { signal: this.context.signal })
            : this.native.find(filter, { signal: this.context.signal }).limit(this.#maxObservableItems + 1).toArray(), this.context.signal);
        if (documents.length > this.#maxObservableItems) throw new RangeError('MongoDB observation exceeds maxObservableItems');
        return documents.map(document => this.codec.deserialize(document));
    }
    private async openObservation<V>(read: () => Promise<V>, pipeline: Document[], overlay: MongoReadModelOverlay | undefined): Promise<MongoObservation<V>> {
        const hello = await this.database.command({ hello: 1 }, { signal: this.context.signal });
        if (typeof hello.setName !== 'string' && hello.msg !== 'isdbgrid')
            throw new Error('MongoDB observe requires a replica set with change streams');
        const operationTime = (hello.operationTime ?? hello.$clusterTime?.clusterTime) as Timestamp | undefined;
        if (!operationTime) throw new Error('MongoDB observe requires an operation time from the server');
        // Through an overlay, a change to production, to a layer's collection or to a layer's tombstones can change the result.
        const stream: ChangeSource = overlay
            ? new MergedChangeStreams([
                ...overlay.collections.map(collection => collection.watch<Document>(pipeline, { startAtOperationTime: operationTime })),
                ...overlay.tombstones.map(tombstones => tombstones.watch<Document>([], { startAtOperationTime: operationTime }))])
            : this.native.watch(pipeline, { startAtOperationTime: operationTime });
        try {
            const initial = await read();
            const observation = new MongoObservation(stream, read, initial, this.context.signal,
                () => { this.#observations.delete(observation as MongoObservation<unknown>); });
            if (this.context.signal.aborted) { await observation.close(); throw new DOMException('Aborted', 'AbortError'); }
            this.#observations.add(observation as MongoObservation<unknown>);
            return observation;
        } catch (error) { await stream.close(); throw error; }
    }
    /** Observe full snapshots as an RxJS observable. Each instance owns one change stream. */
    observe(filter: Filter<Document> = {}): MongoObservable<T[]> {
        return new MongoObservable(() => this.observeIterable(filter));
    }
    /** Observe one keyed document as an RxJS observable, including deletion as `null`. */
    observeById(id: unknown): MongoObservable<T | null> {
        return new MongoObservable(() => this.observeByIdIterable(id));
    }
    /** Open an async-iterable observation for consumers that do not use RxJS. */
    observeIterable(filter: Filter<Document> = {}): Promise<MongoObservation<T[]>> {
        const overlay = this.overlay;
        return this.openObservation(() => this.readForObservation(filter, overlay), [], overlay);
    }
    /** Open an async-iterable keyed observation for consumers that do not use RxJS. */
    observeByIdIterable(id: unknown): Promise<MongoObservation<T | null>> {
        const filter = { _id: this.codec.id(id) } as Filter<Document>;
        const overlay = this.overlay;
        const read = () => this.#findOne(filter, overlay).then(document => document ? this.codec.deserialize(document) : null);
        return this.openObservation(read, [{ $match: { 'documentKey._id': filter._id } }], overlay);
    }
    /** The names of the collections in this collection's database whose changes can change what the current work reads. */
    get watchedCollectionNames(): readonly string[] {
        return this.overlay?.collections.map(collection => collection.collectionName) ?? [this.native.collectionName];
    }
    /** Refuse to join a collection from a different tenant or execution scope. */
    belongsTo(databaseName: string, context: ExecutionContext): boolean {
        return this.database.databaseName === databaseName && this.context === context;
    }
    /** End all observations with the owning Arc execution scope. */
    async [Symbol.asyncDispose](): Promise<void> {
        await Promise.all([...this.#observations].map(observation => observation.close()));
    }
}
