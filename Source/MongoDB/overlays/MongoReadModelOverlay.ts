// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import { currentReadModelOverlay, ReadModelOverlay } from '@cratis/arc.core';
import type { ExecutionContext, ReadModelOverlayLayer } from '@cratis/arc.core';
import { Binary, Long } from 'mongodb';
import type { Collection, Document, MongoClient } from 'mongodb';

/** The separator Chronicle puts between a name and the rehearsal or branch it belongs to. */
export const overlaySeparator = '~';
/** The collection Chronicle keeps the removals of a rehearsal or branch in, with the event store data of the layer. */
export const tombstonesCollectionName = 'branch-tombstones';
/** The field marking which layer a document was read from while the layers are merged. */
export const overlayLayerField = '__cratisOverlayLayer';
/** The field Chronicle stamps a read model with: the sequence number of the last event it handled. */
export const lastHandledEventSequenceNumberField = '__lastHandledEventSequenceNumber';
const documentField = '__cratisOverlayDocument';
const maxInt64 = 2n ** 63n - 1n;

/** Where the event store data of the current work lives. */
export interface MongoOverlayDatabases {
    /** The event store database of a Chronicle namespace, `{database}+es+{namespace}` by default. */
    readonly eventStoreDatabase: (namespace: string) => string | undefined;
}

const guid = /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/;

/**
 * The document ids a removed key can be stored as: the key itself, a standard UUID for a Guid and a number for a
 * numeric key. Chronicle records the key of a removed read model as a string.
 */
export function idsOfRemovedKeys(keys: Iterable<string>): unknown[] {
    const ids: unknown[] = [];
    const seen = new Set<string>();
    const add = (id: unknown, key: string) => { if (!seen.has(key)) { seen.add(key); ids.push(id); } };
    for (const key of keys) {
        add(key, `s:${key}`);
        if (guid.test(key)) add(new Binary(Buffer.from(key.replaceAll('-', ''), 'hex'), Binary.SUBTYPE_UUID), `g:${key.toLowerCase()}`);
        else if (/^-?(0|[1-9]\d{0,14})$/.test(key)) add(Number(key), `n:${key}`);
    }
    return ids;
}

/** A layer of an overlay as MongoDB reads it: the layer's collection and where its removals are recorded. */
export interface MongoOverlayLayer {
    readonly layer: ReadModelOverlayLayer;
    /** The layer's read model collection, `{collection}~{suffix}`, next to production's. */
    readonly collection: Collection<Document>;
    /** The tombstones of the layer, in the event store database of the layer's namespace. */
    readonly tombstones: Collection<Document>;
}

/**
 * Reads a read model collection through a rehearsal or branch on top of production's, as Arc on .NET does. Chronicle keeps
 * the read models of a layer next to production's, in `{collection}~{suffix}`, and what the layer removed as tombstones
 * with the layer's event store data. A read drops what nearer layers removed from each layer, unions the layers, keeps the
 * nearest version of each document and, for a branch of production, reads production as it was at the fork point, before
 * the query's own filter, sort, skip and limit.
 */
export class MongoReadModelOverlay {
    private constructor(readonly production: Collection<Document>, readonly overlay: ReadModelOverlay, readonly layers: readonly MongoOverlayLayer[]) { }

    /**
     * The overlay the current work reads a collection through, or undefined in production: the overlay entered with
     * `enterReadModelOverlay`, otherwise that of the rehearsal the context runs in.
     * @throws when the event store database holding a layer's removals cannot be named.
     */
    static for(context: ExecutionContext, collection: Collection<Document>, client: MongoClient, databases: MongoOverlayDatabases,
        overlay: ReadModelOverlay = currentReadModelOverlay(context)): MongoReadModelOverlay | undefined {
        if (overlay.isProduction) return undefined;
        const tenant = context.tenantId;
        const namespace = tenant === undefined || tenant.toLowerCase() === 'default' ? 'Default' : tenant;
        const layers = overlay.layers.map((layer, index) => {
            const database = databases.eventStoreDatabase(layer.eventStoreNamespace(namespace));
            if (!database) throw new Error(`Reading MongoDB read models through ${layer.suffix} needs the event store database of its ` +
                'namespace for its removals: configure database or eventStoreDatabaseNameResolver');
            return { layer, collection: collection.db.collection(overlay.apply(collection.collectionName, index)),
                tombstones: client.db(database).collection(layer.eventStoreName(tombstonesCollectionName)) };
        });
        return new MongoReadModelOverlay(collection, overlay, layers);
    }

    /** The read model collections, nearest layer first and production last, a change to which can change what the overlay reads. */
    get collections(): readonly Collection<Document>[] { return [...this.layers.map(layer => layer.collection), this.production]; }

    /** The tombstone collections, each once, a change to which can change what the overlay reads. */
    get tombstones(): readonly Collection<Document>[] {
        const seen = new Set<string>();
        return this.layers.map(layer => layer.tombstones).filter(tombstones => {
            const key = `${tombstones.dbName}\n${tombstones.collectionName}`;
            if (seen.has(key)) return false;
            seen.add(key);
            return true;
        });
    }

    /** The ids of the documents each layer removed, nearest layer first. */
    removed(signal?: AbortSignal): Promise<unknown[][]> {
        return Promise.all(this.layers.map(async ({ layer, tombstones }) => {
            const documents = await tombstones.find({ suffix: layer.suffix, container: this.production.collectionName },
                { projection: { _id: 0, key: 1 }, signal }).toArray();
            return idsOfRemovedKeys(documents.map(document => document.key as unknown).filter((key): key is string => typeof key === 'string'));
        }));
    }

    /** The stages reading the merged layers from production's collection, to which the query's own stages are appended. */
    pipeline(removed: readonly (readonly unknown[])[]): Document[] {
        const count = this.layers.length;
        const without = (layers: readonly (readonly unknown[])[]): Document[] => {
            const ids = layers.flat();
            return ids.length ? [{ $match: { _id: { $nin: ids } } }] : [];
        };
        const stages: Document[] = [...without(removed.slice(0, count))];
        const forkPoint = this.overlay.forkPoint;
        if (forkPoint !== undefined) stages.push({ $match: { $or: [{ [lastHandledEventSequenceNumberField]: { $exists: false } },
            { [lastHandledEventSequenceNumberField]: { $lte: Long.fromBigInt(forkPoint > maxInt64 ? maxInt64 : forkPoint) } }] } });
        stages.push({ $set: { [overlayLayerField]: count } });
        this.layers.forEach(({ collection }, layer) => stages.push({ $unionWith: { coll: collection.collectionName,
            pipeline: [...without(removed.slice(0, layer)), { $set: { [overlayLayerField]: layer } }] } }));
        stages.push(
            { $sort: { _id: 1, [overlayLayerField]: 1 } },
            { $group: { _id: '$_id', [documentField]: { $first: '$$ROOT' } } },
            { $replaceWith: `$${documentField}` },
            { $unset: overlayLayerField });
        return stages;
    }

    /** Aggregate over the merged layers: the overlay's stages, then the query's. */
    async aggregate(stages: readonly Document[], options: { signal?: AbortSignal; collation?: Document; maxTimeMS?: number; comment?: unknown } = {}): Promise<Document[]> {
        const removed = await this.removed(options.signal);
        return this.production.aggregate([...this.pipeline(removed), ...stages], options as Parameters<Collection['aggregate']>[1]).toArray();
    }
}

/** The event store database name Chronicle uses for a namespace of the event store a read model database belongs to. */
export const defaultEventStoreDatabase = (database: string | undefined) => (namespace: string): string | undefined =>
    database ? `${database}+es+${namespace}` : undefined;

/** The stages applying a query's filter, sort, skip, limit and projection after the overlay's stages. */
export function queryStages(filter: object, options: { sort?: unknown; skip?: number; limit?: number; projection?: unknown } | undefined): Document[] {
    const sort = orderedSort(options?.sort);
    return [{ $match: filter }, ...sort ? [{ $sort: sort }] : [], ...options?.skip ? [{ $skip: options.skip }] : [],
        ...options?.limit ? [{ $limit: options.limit }] : [], ...options?.projection ? [{ $project: options.projection }] : []];
}

/**
 * The fields of a sort in precedence order, from the forms the MongoDB driver takes for a find: a field name, a list of field
 * names, a `[field, direction]` pair, a list of pairs, a Map or an object. A Map keeps the order of fields an object would
 * reorder, such as numeric names. Text-score `$meta` sorts need a `$text` match first, which the merged layers cannot provide,
 * and the merged documents have no `$natural` order.
 */
function orderedSort(sort: unknown): Map<string, 1 | -1> | undefined {
    if (sort === undefined || sort === null) return undefined;
    const ordered = new Map<string, 1 | -1>();
    for (const [field, direction] of sortEntries(sort)) {
        if (isMeta(direction))
            throw new TypeError('MongoDB reads in a rehearsal or branch cannot sort by $meta: a text score needs $text as the first stage');
        if (field === '$natural')
            throw new TypeError('MongoDB reads in a rehearsal or branch cannot sort by $natural: the merged documents have no natural order');
        ordered.set(`${field as string}`, sortDirection(direction));
    }
    return ordered.size ? ordered : undefined;
}

function sortEntries(sort: unknown): [unknown, unknown][] {
    if (typeof sort === 'string') return [[sort, 1]];
    if (sort instanceof Map) return [...sort as Map<unknown, unknown>];
    if (!Array.isArray(sort)) {
        if (typeof sort !== 'object' || sort === null) throw new TypeError(`Invalid MongoDB sort: ${String(sort)}`);
        return Object.entries(sort);
    }
    if (Array.isArray(sort[0])) return sort as [unknown, unknown][];
    if (sort.length === 2 && (isDirection(sort[1]) || isMeta(sort[1]))) return [[sort[0], sort[1]]];
    return sort.map(field => [field, 1]);
}

function isMeta(direction: unknown): boolean {
    return typeof direction === 'object' && direction !== null && '$meta' in direction;
}

function isDirection(direction: unknown): boolean {
    try { sortDirection(direction); return true; }
    catch { return false; }
}

function sortDirection(direction: unknown): 1 | -1 {
    switch (`${direction as string}`.toLowerCase()) {
        case '1': case 'asc': case 'ascending': return 1;
        case '-1': case 'desc': case 'descending': return -1;
        default: throw new TypeError(`Invalid MongoDB sort direction: ${JSON.stringify(direction)}`);
    }
}
