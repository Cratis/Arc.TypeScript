// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import { ArcApplicationBuilder, readModelCollectionNameResolver, serviceToken } from '@cratis/arc.core';
import type { ExecutionContext, ServiceScope } from '@cratis/arc.core';
import { ArcApplicationBuilder as FetchArcApplicationBuilder } from '@cratis/arc.core/fetch';
import { MongoClientFactory } from './MongoClientFactory.js';
import { MongoCollection } from './MongoCollection.js';
import { MongoDBWatcher } from './MongoDBWatcher.js';
import { MongoReadModelForCommandResolver } from './MongoReadModelForCommandResolver.js';
import type { MongoDBOptions } from './MongoDBOptions.js';
import { mongoCollection } from './collectionToken.js';
import { defaultMongoNamingPolicy } from './MongoNamingPolicy.js';
import { resolveMongoCollectionName } from './resolveMongoCollectionName.js';
import { defaultEventStoreDatabase } from './overlays/MongoReadModelOverlay.js';

/** Public token for applications needing to resolve clients explicitly. */
export const mongoClientFactory = serviceToken<MongoClientFactory>('MongoClientFactory');
/** Scoped watcher: resolve it in the same tenant scope as the collections it observes. */
export const mongoDBWatcher = serviceToken<MongoDBWatcher>('MongoDBWatcher');

export function withMongoDB(builder: ArcApplicationBuilder, configured: MongoDBOptions): ArcApplicationBuilder {
    const settings = { ...builder.configuration.Cratis?.MongoDB };
    if (configured.client || configured.server || configured.serverResolver) delete settings.server;
    const options = { ...settings, ...configured };
    if (!options.database && !options.databaseNameResolver) throw new Error('MongoDB requires database or databaseNameResolver');
    const factory = new MongoClientFactory(options);
    builder.services.addSingleton(mongoClientFactory, () => factory);
    // Lets integrations that store read models elsewhere, such as Chronicle, use the collection Arc reads from.
    // Arc reads only the classes registered in readModels, so any other class keeps the other integration's name.
    builder.services.addSingleton(readModelCollectionNameResolver, () => (type: new () => object) =>
        options.readModels.includes(type) ? resolveMongoCollectionName(options, type) : undefined);
    builder.services.addScoped(MongoReadModelForCommandResolver, () => new MongoReadModelForCommandResolver(options));
    builder.addReadModelForCommandResolver(MongoReadModelForCommandResolver);
    const eventStoreDatabase = options.eventStoreDatabaseNameResolver ?? defaultEventStoreDatabase(options.database);
    const resolveDatabase = async (scope: ServiceScope) => {
        const context: ExecutionContext | undefined = scope.identity;
        if (!context?.tenantId) throw new Error('A tenant is required for MongoDB access');
        const tenantId = context.tenantId.toLowerCase();
        const name = options.databaseNameResolver ? options.databaseNameResolver(tenantId, context) :
            tenantId === 'default' ? options.database : `${options.database}+${tenantId}`;
        if (!name) throw new Error('MongoDB database resolver returned no database');
        const client = (await scope.resolve(mongoClientFactory)).get(context);
        return { context, database: client.db(name) };
    };
    builder.services.addScoped(mongoDBWatcher, async scope => {
        const { context, database } = await resolveDatabase(scope);
        return new MongoDBWatcher(database, context);
    });
    for (const type of options.readModels) {
        const token = mongoCollection(type);
        builder.services.addScoped(token, async scope => {
            const { context, database } = await resolveDatabase(scope);
            const namingPolicy = options.namingPolicy ?? defaultMongoNamingPolicy;
            return new MongoCollection(database.collection(resolveMongoCollectionName(options, type)), database, type, context, {
                ignoreConventions: options.ignoreConventions, maxObservableItems: options.maxObservableItems,
                maxPageSize: options.maxPageSize, namingPolicy, eventStoreDatabase
            });
        });
    }
    return builder;
}

declare module '@cratis/arc.core/fetch' {
    interface ArcBuilderExtensions {
        /** Attach MongoDB after importing @cratis/arc.mongodb. */
        withMongoDB(options: MongoDBOptions): this;
    }
}

ArcApplicationBuilder.registerExtension('mongodb', withMongoDB);
ArcApplicationBuilder.prototype.withMongoDB = function (options: MongoDBOptions) {
    return this.extend('mongodb', options);
};
FetchArcApplicationBuilder.prototype.withMongoDB = function (options: MongoDBOptions) {
    return this.extend('mongodb', options);
};
