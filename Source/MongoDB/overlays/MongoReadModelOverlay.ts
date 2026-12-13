// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import { physicalRehearsalName } from '@cratis/arc.core';
import type { ExecutionContext } from '@cratis/arc.core';
import { Binary } from 'mongodb';
import type { Collection, Document, MongoClient } from 'mongodb';

/** The separator Chronicle puts between a name and the rehearsal it belongs to. */
export const overlaySeparator = '~';
/** The collection Chronicle keeps the removals of a rehearsal in, in the rehearsal's own event store database. */
export const tombstonesCollectionName = 'branch-tombstones';
/** The field marking which layer a document was read from while the layers are merged. */
export const overlayLayerField = '__cratisOverlayLayer';
const documentField = '__cratisOverlayDocument';

/** Where the read models of the current work live. */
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

/**
 * Reads a read model collection in a rehearsal on top of production's, as Arc on .NET does. Chronicle keeps the read models
 * of the rehearsal `Staging` next to production's, in `{collection}~staging`, and what the rehearsal removed as tombstones
 * in the rehearsal's own event store database. A read drops the removed documents from production, unions the layers and
 * keeps the rehearsal's version of each document, before the query's own filter, sort, skip and limit.
 */
export class MongoReadModelOverlay {
    /** The collection of the rehearsal's read models. */
    readonly rehearsalCollection: Collection<Document>;

    private constructor(readonly production: Collection<Document>, readonly suffix: string, readonly tombstones: Collection<Document>) {
        this.rehearsalCollection = production.db.collection(`${production.collectionName}${overlaySeparator}${suffix}`);
    }

    /**
     * The overlay of the work a context runs, or undefined in production.
     * @throws when the work runs in a rehearsal and the event store database of its namespace cannot be named.
     */
    static for(context: ExecutionContext, collection: Collection<Document>, client: MongoClient, databases: MongoOverlayDatabases): MongoReadModelOverlay | undefined {
        const rehearsal = context.rehearsal?.rehearsal;
        if (rehearsal === undefined) return undefined;
        const suffix = physicalRehearsalName(rehearsal.name);
        const tenant = context.tenantId;
        const namespace = tenant === undefined || tenant.toLowerCase() === 'default' ? 'Default' : tenant;
        const database = databases.eventStoreDatabase(`${namespace}${overlaySeparator}${suffix}`);
        if (!database) throw new Error(`Reading MongoDB read models in the rehearsal ${rehearsal.name} needs the event store database of the ` +
            'namespace for its removals: configure database or eventStoreDatabaseNameResolver');
        return new MongoReadModelOverlay(collection, suffix, client.db(database).collection(tombstonesCollectionName));
    }

    /** The collections a change to which can change what the overlay reads. */
    get watched(): readonly Collection<Document>[] { return [this.production, this.rehearsalCollection, this.tombstones]; }

    /** The ids of the production documents the rehearsal removed. */
    async removed(signal?: AbortSignal): Promise<unknown[]> {
        const documents = await this.tombstones.find({ suffix: this.suffix, container: this.production.collectionName },
            { projection: { _id: 0, key: 1 }, signal }).toArray();
        return idsOfRemovedKeys(documents.map(document => document.key as unknown).filter((key): key is string => typeof key === 'string'));
    }

    /** The stages reading the merged layers, to which the query's own stages are appended. */
    pipeline(removed: readonly unknown[]): Document[] {
        const without: Document[] = removed.length ? [{ $match: { _id: { $nin: [...removed] } } }] : [];
        return [
            ...without,
            { $set: { [overlayLayerField]: 1 } },
            { $unionWith: { coll: this.rehearsalCollection.collectionName, pipeline: [{ $set: { [overlayLayerField]: 0 } }] } },
            { $sort: { _id: 1, [overlayLayerField]: 1 } },
            { $group: { _id: '$_id', [documentField]: { $first: '$$ROOT' } } },
            { $replaceWith: `$${documentField}` },
            { $unset: overlayLayerField }
        ];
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
    const sort = options?.sort;
    if (sort !== undefined && (typeof sort !== 'object' || sort === null || Array.isArray(sort) || sort instanceof Map))
        throw new TypeError('MongoDB reads in a rehearsal take a sort object of field names and 1 or -1');
    return [{ $match: filter }, ...sort && Object.keys(sort).length ? [{ $sort: sort }] : [], ...options?.skip ? [{ $skip: options.skip }] : [],
        ...options?.limit ? [{ $limit: options.limit }] : [], ...options?.projection ? [{ $project: options.projection }] : []];
}
