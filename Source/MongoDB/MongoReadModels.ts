// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import { markRawReadModelDocument, QueryPagingRequired, queryPage as createQueryPage, SortDirection } from '@cratis/arc.core';
import type { ExecutionContext, PageRequest, QueryOptions, QueryPage, SortRequest } from '@cratis/arc.core';
import { ObjectId } from 'mongodb';
import type { Collection, CountDocumentsOptions, Document, Filter, FindOptions, WithId } from 'mongodb';
import { MongoReadModelOverlay, queryStages } from './overlays/MongoReadModelOverlay.js';
import type { MongoPage } from './MongoPage.js';
import type { MongoReadModelsOptions } from './MongoReadModelsOptions.js';
import type { MongoPageFindOptions } from './MongoPageFindOptions.js';

type MongoSort = MongoPageFindOptions<Document>['sort'];
type PageRead<T extends Document> = { request: PageRequest; options: MongoPageFindOptions<T> | undefined; rejectUnpaged: boolean };
type PageSource<T extends Document> = { collection: Collection<T>; overlay: MongoReadModelOverlay | undefined; filter: Filter<T> };
type AggregationOptions = { signal: AbortSignal; collation?: Document; maxTimeMS?: number };
type PageOptions = { countOptions: CountDocumentsOptions & { signal: AbortSignal }; collation?: Document; maxTimeMS?: number };
type PageQuery<T extends Document> = PageRead<T> & { sort: MongoSort; aggregation: AggregationOptions };

const isFiniteNumber = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);

/** The subject Chronicle stamped as __subject, otherwise a string or finite numeric _id. */
function defaultSubject(stored: unknown, id: unknown): string | undefined {
    if (typeof stored === 'string' && stored) return stored;
    return typeof id === 'string' || isFiniteNumber(id) ? String(id) : undefined;
}

const isPrimitiveIdentity = (id: unknown): boolean =>
    typeof id === 'string' || typeof id === 'boolean' || typeof id === 'bigint' || isFiniteNumber(id);

// Each check reads the request in the order of the original single condition, short-circuiting the same way.
const rejectsPage = (request: PageRequest): boolean => !Number.isSafeInteger(request.page) || request.page < 0;
const rejectsPageSize = (request: PageRequest): boolean => !Number.isSafeInteger(request.pageSize) || request.pageSize <= 0;
const rejectsOffset = (request: PageRequest): boolean => !Number.isSafeInteger(request.page * request.pageSize);
const isInvalidPageRequest = (request: PageRequest): boolean => rejectsPage(request) || rejectsPageSize(request) || rejectsOffset(request);

function isPlainObject(value: unknown): value is object {
    if (typeof value !== 'object' || value === null) return false;
    if (Array.isArray(value)) return false;
    return Object.getPrototypeOf(value) === Object.prototype || Object.getPrototypeOf(value) === null;
}

const isSortEntry = ([field, direction]: [string, unknown]): boolean => Boolean(field) && (direction === 1 || direction === -1);

const isValidSort = (sort: unknown): boolean => isPlainObject(sort) && Object.entries(sort).every(isSortEntry);

function rejectInvalidSort(sort: unknown): void {
    if (sort !== undefined && !isValidSort(sort))
        throw new TypeError('Paged MongoDB sort requires an object of field names and 1 or -1 directions');
}

/** Paging needs a total order: _id breaks ties unless the caller sorts by it. */
const withIdTiebreaker = (sort: MongoSort) =>
    ({ ...sort, ...(!sort || !Object.hasOwn(sort, '_id') ? { _id: 1 as const } : {}) });

const isKnownDirection = (sorting: SortRequest): boolean =>
    sorting.direction === SortDirection.Ascending || sorting.direction === SortDirection.Descending;

/** Arc's sorting first, then the caller's remaining sort fields. */
function sortFor(sorting: SortRequest | undefined, findOptions: { sort?: MongoSort } | undefined): MongoSort {
    if (!sorting) return findOptions?.sort;
    return { [sorting.field]: sorting.direction === SortDirection.Ascending ? 1 as const : -1 as const,
        ...Object.fromEntries(Object.entries(findOptions?.sort ?? {}).filter(([field]) => field !== sorting.field)) };
}

/** Read the caller's count options once, before the overlay exists; aggregation options are built from them afterwards. */
function pageOptionsFor(context: ExecutionContext, options: MongoPageFindOptions<Document> | undefined): PageOptions {
    const { collation, hint, session, readPreference, readConcern, maxTimeMS, comment } = options ?? {};
    // Driver 6.21 accepts signal in the aggregation cursor used by countDocuments, but omits it from CountDocumentsOptions.
    const countOptions = { collation, hint, session, readPreference, readConcern, maxTimeMS, comment, signal: context.signal };
    return { countOptions, collation, maxTimeMS };
}

/** Built after overlay creation: the signal is read at the same point as before, and one object serves count and items. */
const aggregationOptions = (context: ExecutionContext, { collation, maxTimeMS }: PageOptions): AggregationOptions =>
    ({ signal: context.signal, ...collation ? { collation } : {}, ...maxTimeMS ? { maxTimeMS } : {} });

/**
 * Read-only access to an application-owned collection in an explicitly resolved tenant database. Work in a rehearsal reads
 * the rehearsal's documents on top of production's, through {@link MongoReadModelOverlay}.
 */
export class MongoReadModels<T extends Document, I> {
    private readonly maxPageSize: number;
    constructor(private readonly options: MongoReadModelsOptions<T, I>, private readonly collectionName: string) {
        this.maxPageSize = options.maxPageSize ?? 100;
        if (!collectionName) throw new Error('A collection name is required');
        if (options.maxPageSize !== undefined && (!Number.isSafeInteger(options.maxPageSize) || options.maxPageSize <= 0))
            throw new RangeError('maxPageSize must be a positive safe integer');
        if (options.subjectFor && !options.readModel) throw new Error('subjectFor requires readModel');
    }

    /** Typed raw documents are whole documents; a projection would hide fields from the release. */
    private rejectProjection(options?: { projection?: unknown }): void {
        if (this.options.readModel && options?.projection !== undefined)
            throw new Error(`MongoDB projections are not supported for raw ${this.options.readModel.name} documents`);
    }

    private mark(context: ExecutionContext, document: WithId<T>): WithId<T> {
        const model = this.options.readModel;
        if (!model) return document;
        const id: unknown = document._id;
        // Chronicle stamps the subject it encrypted with as __subject; the release checks any explicit subject against it.
        const stored: unknown = (document as Document).__subject;
        const subject = this.options.subjectFor ? this.options.subjectFor(document) : defaultSubject(stored, id);
        if (typeof subject !== 'string' || !subject)
            throw new Error(`Raw ${model.name} document has no subject; use a string __subject or _id, or subjectFor`);
        return markRawReadModelDocument(document, { model, tenantId: context.tenantId!, subject });
    }

    private collection(context: ExecutionContext) {
        if (!context.tenantId) throw new Error('A tenant is required for MongoDB read-model access');
        const database = this.options.databaseForTenant(context.tenantId, context);
        if (!database) throw new Error('The tenant database resolver returned no database');
        return this.options.client.db(database).collection<T>(this.collectionName);
    }

    /** The rehearsal the work reads in, on top of production; undefined in production. */
    private overlay(context: ExecutionContext, collection: Collection<T>): MongoReadModelOverlay | undefined {
        return MongoReadModelOverlay.for(context, collection as unknown as Collection<Document>, this.options.client,
            { eventStoreDatabase: namespace => this.options.eventStoreDatabaseNameResolver?.(namespace) });
    }

    /** Always derive the filter through the application's typed callback. */
    async find(context: ExecutionContext, input: I, options?: FindOptions<T>): Promise<WithId<T>[]> {
        this.rejectProjection(options);
        const collection = this.collection(context);
        const filter = this.options.filterFor(input, context);
        const overlay = this.overlay(context, collection);
        const documents = overlay
            ? await overlay.aggregate(queryStages(filter, options), { signal: context.signal }) as WithId<T>[]
            : await collection.find(filter, { ...options, signal: context.signal }).toArray();
        return documents.map(document => this.mark(context, document));
    }

    /** Only primitive or BSON ObjectId identities are accepted; never interpret caller input as a filter. */
    async findById(context: ExecutionContext, input: I, id: string | number | boolean | bigint | ObjectId): Promise<WithId<T> | null> {
        if (!(id instanceof ObjectId) && !isPrimitiveIdentity(id))
            throw new TypeError('A primitive or BSON ObjectId is required for findById');
        const collection = this.collection(context);
        const filter = this.options.filterFor(input, context);
        const overlay = this.overlay(context, collection);
        const both = { $and: [filter, { _id: id }] } as Filter<T>;
        const document = overlay
            ? (await overlay.aggregate([{ $match: both }, { $limit: 1 }], { signal: context.signal }))[0] as WithId<T> | undefined ?? null
            : await collection.findOne(both, { signal: context.signal });
        return document ? this.mark(context, document) : null;
    }

    /** Read a bounded first page when Arc has no paging; never silently ignore sorting. */
    async queryPage(context: ExecutionContext, input: I, options: QueryOptions,
        findOptions?: MongoPageFindOptions<T>): Promise<QueryPage<WithId<T>>> {
        const sorting = options.sorting;
        if (sorting) this.rejectUnsortable(sorting);
        const sort = sortFor(sorting, findOptions);
        const page = await this.readPage(context, input, {
            request: options.paging ?? { page: 0, pageSize: this.maxPageSize }, options: { ...findOptions, sort }, rejectUnpaged: !options.paging
        });
        return createQueryPage(page.items, page.paging.totalItems, sorting);
    }

    private rejectUnsortable(sorting: SortRequest): void {
        if (!isKnownDirection(sorting)) throw new TypeError('MongoDB sorting direction must be asc or desc');
        if (!this.options.sortableFields?.includes(sorting.field))
            throw new Error(`MongoDB sorting is not allowed for field: ${sorting.field}`);
    }

    async page(context: ExecutionContext, input: I, request: PageRequest, options?: MongoPageFindOptions<T>): Promise<MongoPage<T>> {
        return this.readPage(context, input, { request, options, rejectUnpaged: false });
    }

    /** Validate the page and return the caller's sort, read once. */
    private validatedSort(request: PageRequest, options: MongoPageFindOptions<T> | undefined): MongoSort {
        if (isInvalidPageRequest(request))
            throw new RangeError('Paging requires a nonnegative page and positive pageSize within safe integer bounds');
        if (request.pageSize > this.maxPageSize) throw new QueryPagingRequired(this.maxPageSize);
        this.rejectProjection(options);
        const sort = options?.sort;
        rejectInvalidSort(sort);
        return sort;
    }

    private async readPage(context: ExecutionContext, input: I, { request, options, rejectUnpaged }: PageRead<T>): Promise<MongoPage<T>> {
        const orderedSort = withIdTiebreaker(this.validatedSort(request, options));
        const collection = this.collection(context);
        const filter = this.options.filterFor(input, context);
        const pageOptions = pageOptionsFor(context, options);
        const overlay = this.overlay(context, collection);
        const aggregation = aggregationOptions(context, pageOptions);
        const totalItems = overlay
            ? Number((await overlay.aggregate([{ $match: filter }, { $count: 'total' }], aggregation))[0]?.total ?? 0)
            : await collection.countDocuments(filter, pageOptions.countOptions);
        if (rejectUnpaged && totalItems > this.maxPageSize) throw new QueryPagingRequired(this.maxPageSize, true);
        const items = await this.pageItems(context, { collection, overlay, filter },
            { request, options, rejectUnpaged, sort: orderedSort, aggregation });
        return { items: items.map(document => this.mark(context, document)), paging: { page: request.page, size: request.pageSize,
            totalItems, totalPages: Math.ceil(totalItems / request.pageSize) } };
    }

    /** Returns the driver's promise unawaited so the caller's single await matches a direct driver call. */
    private pageItems(context: ExecutionContext, { collection, overlay, filter }: PageSource<T>,
        { request, options, sort, aggregation }: PageQuery<T>): Promise<WithId<T>[]> {
        if (overlay) return overlay.aggregate(queryStages(filter, { ...options, sort, skip: request.page * request.pageSize,
            limit: request.pageSize }), aggregation) as Promise<WithId<T>[]>;
        return collection.find(filter, { ...options, sort, signal: context.signal })
            .skip(request.page * request.pageSize).limit(request.pageSize).toArray();
    }
}
