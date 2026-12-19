// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import { currentReadModelOverlay, SortDirection } from '@cratis/arc.core';
import type { ReadModelOverlay } from '@cratis/arc.core';
import { asc, desc, eq, getTableColumns, is } from 'drizzle-orm';
import type { Column, SQL, Subquery, Table } from 'drizzle-orm';
import { getTableConfig, pgTable, PgSchema, PgTable } from 'drizzle-orm/pg-core';
import { InvalidQuerySort, QueryPagingRequired, queryPage } from '@cratis/arc.core';
import type { QueryOptions, QueryPage } from '@cratis/arc.core';
import type { DrizzleDatabase } from './DrizzleDatabase.js';
import type { DrizzleFilter } from './DrizzleFilter.js';
import { DrizzleModelCodec } from './DrizzleModelCodec.js';
import type { DrizzleChangeNotifications } from './DrizzleChangeNotifications.js';
import type { DrizzleObservationBinding } from './DrizzleObservationBinding.js';
import type { DrizzleObservationLease } from './DrizzleObservationLease.js';
import { DrizzleObservable } from './DrizzleObservable.js';
import { DrizzleObservationSession } from './DrizzleObservationSession.js';
import { DrizzleDialect } from './DrizzleDialect.js';
import { DrizzleReadModelOverlay } from './overlays/DrizzleReadModelOverlay.js';
import type { DrizzleOverlaySettings } from './overlays/DrizzleReadModelOverlay.js';
import { chronicleSuffixedName } from './overlays/chronicleSuffixedName.js';

// Each Drizzle driver implements these query-builder operations and maps selected columns on execute.
type SelectQuery = {
    where(filter: DrizzleFilter): SelectQuery;
    orderBy(...columns: SQL[]): SelectQuery;
    limit(size: number): SelectQuery;
    offset(index: number): SelectQuery;
    execute(): Promise<Record<string, unknown>[]> | Record<string, unknown>[];
};
type ReadDatabase = {
    select(fields: Record<string, Column>): { from(table: Table | Subquery): SelectQuery };
    $count(table: Table | Subquery, filter: DrizzleFilter): PromiseLike<number> | number;
};

const isInvalidPage = (page: number, pageSize: number): boolean =>
    !Number.isSafeInteger(page) || page < 0 || !Number.isSafeInteger(pageSize) || pageSize < 1 || !Number.isSafeInteger(page * pageSize);

/**
 * Tenant-bound read API; this handle exposes no writer, but does not enforce database permissions. Work in a rehearsal, or in
 * an overlay entered with `enterReadModelOverlay` such as a branch's, reads the rehearsal's or branch's rows on top of
 * production's, through {@link DrizzleReadModelOverlay}.
 */
export class DrizzleReadModels<T extends object> {
    private readonly codec: DrizzleModelCodec<T>;
    private readonly keys: Column[];
    private readonly columns: Record<string, Column>;
    readonly #observations = new Set<DrizzleObservable<unknown>>();
    #disposed = false;
    readonly #binding?: DrizzleObservationBinding;
    readonly #signal?: AbortSignal;
    readonly #overlay?: DrizzleOverlaySettings;
    /**
     * @param overlay - The execution reads run for and where the removals of a rehearsal or branch are; without it, reads
     * always read production.
     */
    constructor(private readonly database: DrizzleDatabase, readonly table: Table, type: new () => T,
        private readonly maxPageSize = 100, codec?: DrizzleModelCodec<T>,
        notifications?: DrizzleChangeNotifications | DrizzleObservationBinding, tenant?: string,
        signal?: AbortSignal, overlay?: Omit<DrizzleOverlaySettings, 'keyValue'>) {
        this.#binding = notifications && 'notifications' in notifications ? notifications :
            notifications && tenant ? { notifications, tenant, signal } : undefined;
        this.#signal = this.#binding?.signal ?? signal;
        if (!Number.isSafeInteger(maxPageSize) || maxPageSize <= 0 || maxPageSize > 10000)
            throw new RangeError('maxPageSize must be between 1 and 10000');
        this.columns = getTableColumns(table);
        this.keys = Object.values(this.columns).filter(column => column.primary);
        if (!this.keys.length) throw new Error('A Drizzle read model requires a primary key for stable paging');
        this.codec = codec ?? new DrizzleModelCodec(type, this.columns);
        if (overlay) {
            const keyName = this.keys.length === 1 ? Object.entries(this.columns).find(([, column]) => column === this.keys[0])![0] : undefined;
            this.#overlay = { ...overlay, keyValue: key => keyName === undefined ? undefined : this.codec.keyValue(keyName, key) };
        }
        this.#signal?.addEventListener('abort', this.abort, { once: true });
    }

    /** The overlay the current work reads through. */
    private currentOverlay(): ReadModelOverlay | undefined {
        return this.#overlay ? currentReadModelOverlay(this.#overlay.context) : undefined;
    }

    /** What a read selects from: the table, or the derived table of the overlay. */
    private source(overlay: ReadModelOverlay | undefined): Promise<Table | Subquery> | Table {
        return overlay && this.#overlay ? DrizzleReadModelOverlay.sourceFor(this.database, this.table, this.#overlay, overlay) : this.table;
    }

    private async count(filter: DrizzleFilter, overlay: ReadModelOverlay | undefined): Promise<number> {
        const total = await this.db.$count(await this.source(overlay), filter);
        if (!Number.isSafeInteger(total) || total < 0) throw new Error('Invalid Drizzle count');
        return total;
    }

    private get db(): ReadDatabase { return this.database as ReadDatabase; }

    private order(sorting?: QueryOptions['sorting']): SQL[] {
        if (sorting && (sorting.direction !== SortDirection.Ascending && sorting.direction !== SortDirection.Descending ||
            !this.codec.sortableFields.has(sorting.field)))
            throw new InvalidQuerySort(`Unknown Drizzle model field: ${sorting.field}`);
        const sortColumn = sorting ? this.columns[sorting.field]! : this.keys[0]!;
        return [sorting?.direction === SortDirection.Descending ? desc(sortColumn) : asc(sortColumn),
            ...this.keys.filter(key => key !== sortColumn).map(key => asc(key))];
    }

    private async select(filter: DrizzleFilter, sorting: QueryOptions['sorting'], limit: number, offset = 0,
        overlay = this.currentOverlay()): Promise<T[]> {
        const order = this.order(sorting);
        const rows = await this.db.select(this.codec.selection).from(await this.source(overlay)).where(filter)
            .orderBy(...order).limit(limit).offset(offset).execute();
        return rows.map(row => this.codec.deserialize(row));
    }

    private validatePage(options: QueryOptions): { page: number; pageSize: number } {
        const { page, pageSize } = options.paging ?? { page: 0, pageSize: this.maxPageSize };
        if (isInvalidPage(page, pageSize)) throw new RangeError('Invalid Drizzle page');
        if (pageSize > this.maxPageSize) throw new QueryPagingRequired(this.maxPageSize);
        this.order(options.sorting);
        return { page, pageSize };
    }

    private listenForChanges(overlay: ReadModelOverlay | undefined, changed: (catchup?: boolean) => void,
        fail: (error: Error) => void, complete: () => void): DrizzleObservationLease | (() => void) {
        const { notifications, tenant, postgresql } = this.#binding!;
        if (!postgresql) return notifications.listen(tenant, this.table, changed);
        const base = postgresql.acquire(tenant, this.database, this.table, changed, fail, complete);
        if (!overlay || overlay.isProduction || !is(this.table, PgTable)) return base;

        const { name, schema } = getTableConfig(this.table);
        const layers = new Set<DrizzleObservationLease>();
        let released = false;
        const listenToLayer = async (suffix: string): Promise<void> => {
            const layerName = chronicleSuffixedName(name, suffix, DrizzleDialect.PostgreSQL);
            let lease: DrizzleObservationLease | undefined;
            const skip = (error: unknown): void => {
                if (lease && !layers.delete(lease)) return;
                lease?.release();
                if (!released) console.warn(`Drizzle observation skipped PostgreSQL overlay table '${layerName}'`, error);
            };
            try {
                const layer = schema === undefined ? pgTable(layerName, {}) : new PgSchema(schema).table(layerName, {});
                lease = postgresql.acquire(tenant, this.database, layer, changed, skip);
                layers.add(lease);
                await lease.ready;
            } catch (error) { skip(error); }
        };
        // Layers not ready at subscription are skipped until the next subscription.
        const ready = base.ready.then(async () => {
            if (!released) await Promise.all(overlay.suffixes.map(listenToLayer));
        });
        return { ...base, ready, release: () => {
            released = true;
            for (const layer of layers) layer.release();
            layers.clear();
            base.release();
        } };
    }

    private observeWith<Value>(overlay: ReadModelOverlay | undefined, read: () => Promise<Value>): DrizzleObservable<Value> {
        const canStart = (): void => {
            if (this.#disposed || this.#signal?.aborted) throw new Error('Drizzle read models have been disposed');
            if (!this.#binding?.notifications.enabled && !this.#binding?.postgresql) throw new Error(
                'Drizzle observation is not enabled; set observation: DrizzleObservation.InProcess in withDrizzle');
        };
        const observable = new DrizzleObservable<Value>(onClose => new DrizzleObservationSession(read,
            (changed, fail, complete) => this.listenForChanges(overlay, changed, fail, complete), this.#signal, onClose), canStart,
        () => this.#observations.add(observable), () => this.#observations.delete(observable));
        return observable;
    }

    /** Experimental: observe a complete small result; overflow fails instead of emitting a truncated list. */
    observe(filter?: DrizzleFilter): DrizzleObservable<T[]> {
        const overlay = this.currentOverlay();
        return this.observeWith(overlay, async () => {
            const items = await this.select(filter, undefined, this.maxPageSize + 1, 0, overlay);
            if (items.length > this.maxPageSize) throw new QueryPagingRequired(this.maxPageSize, true,
                `The result exceeds the maximum of ${this.maxPageSize} items; narrow the filter, or use observePage through defineObservableQuery for paged results`);
            return items;
        });
    }

    /** Experimental: observe a fixed SQL-sorted page. Count and rows converge after announced concurrent writes. */
    observePage(filter: DrizzleFilter, options: QueryOptions): DrizzleObservable<QueryPage<T>> {
        const { page, pageSize } = this.validatePage(options);
        const overlay = this.currentOverlay();
        return this.observeWith(overlay, async () => {
            for (let attempt = 0; attempt < 3; attempt++) {
                const total = await this.count(filter, overlay);
                if (!options.paging && total > this.maxPageSize) throw new QueryPagingRequired(this.maxPageSize, true);
                const items = await this.select(filter, options.sorting, pageSize, page * pageSize, overlay);
                if (items.length === Math.min(pageSize, Math.max(0, total - page * pageSize)))
                    return queryPage(items, total, options.sorting);
            }
            throw new Error('Drizzle observation could not read a consistent page');
        });
    }

    /** Experimental: emit null for a missing or deleted single-key row. */
    observeById(key: string): DrizzleObservable<T | null> {
        if (this.keys.length !== 1) throw new Error('Drizzle command read models require a single primary key');
        const overlay = this.currentOverlay();
        return this.observeWith(overlay, () => this.byId(key, overlay));
    }

    private readonly abort = (): void => { void this[Symbol.asyncDispose](); };

    /** End and release all observations owned by this read-model scope. */
    async [Symbol.asyncDispose](): Promise<void> {
        if (this.#disposed) return;
        this.#disposed = true;
        this.#signal?.removeEventListener('abort', this.abort);
        for (const observation of this.#observations) observation.close();
        this.#observations.clear();
    }

    /** Return at most maxPageSize matches, never an unbounded result. */
    async find(filter: DrizzleFilter, sorting?: QueryOptions['sorting']): Promise<T[]> {
        this.order(sorting);
        const overlay = this.currentOverlay();
        const total = await this.count(filter, overlay);
        if (total > this.maxPageSize) throw new QueryPagingRequired(this.maxPageSize, true,
            `The result exceeds the maximum of ${this.maxPageSize} items; use queryPage for paged results`);
        return this.select(filter, sorting, this.maxPageSize, 0, overlay);
    }

    /** Return the first match in stable primary-key order. */
    async findOne(filter: DrizzleFilter): Promise<T | undefined> {
        return (await this.select(filter, undefined, 1))[0];
    }

    /** Find by the single declared primary key, binding a typed key for custom columns and a primitive for plain columns. */
    async findById(key: string): Promise<T | null> {
        if (this.keys.length !== 1) throw new Error('Drizzle command read models require a single primary key');
        return this.byId(key, this.currentOverlay());
    }

    private async byId(key: string, overlay: ReadModelOverlay | undefined): Promise<T | null> {
        const column = this.keys[0]!;
        const name = Object.entries(this.columns).find(([, candidate]) => candidate === column)![0];
        return (await this.select(eq(column, this.codec.keyValue(name, key)), undefined, 1, 0, overlay))[0] ?? null;
    }

    /** Push a typed predicate, count, sort and page into SQL; never load the unbounded result before paging. */
    async queryPage(filter: DrizzleFilter, options: QueryOptions): Promise<QueryPage<T>> {
        const { page, pageSize } = this.validatePage(options);
        const overlay = this.currentOverlay();
        const total = await this.count(filter, overlay);
        if (!options.paging && total > this.maxPageSize) throw new QueryPagingRequired(this.maxPageSize, true);
        const items = await this.select(filter, options.sorting, pageSize, page * pageSize, overlay);
        return queryPage(items, total, options.sorting);
    }
}
