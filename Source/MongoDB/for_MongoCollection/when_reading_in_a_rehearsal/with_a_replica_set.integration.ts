// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import { ArcApplication, enterReadModelOverlay, productionRehearsalContext, ReadModelOverlay, Rehearsals, SortDirection } from '@cratis/arc.core';
import type { ExecutionContext } from '@cratis/arc.core';
import { Guid } from '@cratis/fundamentals';
import { afterEach, beforeEach, describe, it, should } from 'vitest';
import { given } from '../../given.js';
import type { Document } from 'mongodb';
import { filter, firstValueFrom, ReplaySubject, take, timeout } from 'rxjs';
import { mongoCollection, mongoDBWatcher, MongoReadModels } from '../../index.js';
import type { MongoCollection } from '../../MongoCollection.js';
import { a_replica_set } from '../given/a_replica_set.js';
import { TaskRecord } from '../given/TaskRecord.js';

should();
const task = (id: string, title: string) => Object.assign(new TaskRecord(), { id: Guid.parse(id), title });
const [a, b, c, d, e] = ['00000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-00000000000b',
    '00000000-0000-0000-0000-00000000000c', '00000000-0000-0000-0000-00000000000d', '00000000-0000-0000-0000-00000000000e'];
const titles = (tasks: TaskRecord[]) => tasks.map(_ => _.title).sort();

describe('when reading MongoDB read models in a rehearsal', given(a_replica_set, context => {
    let application: ArcApplication;
    const eventStore = (namespace: string) => `${context.name}_es_${namespace}`;
    const staging = new Rehearsals([{ name: 'Staging' }]).get('Staging');
    const rehearsing = (): ExecutionContext => ({ ...context.context('acme'), rehearsal: { ...productionRehearsalContext, rehearsal: staging } });
    const inScope = async <T>(execution: ExecutionContext, read: (tasks: MongoCollection<TaskRecord>) => Promise<T>): Promise<T> => {
        const scope = application.server.services.createScope(execution);
        try { return await read(await scope.resolve(mongoCollection(TaskRecord))); }
        finally { await scope.dispose(); }
    };
    beforeEach(async () => {
        if (!process.env.ARC_MONGO_TEST_URI) throw new Error('ARC_MONGO_TEST_URI is required');
        await context.client.connect();
        const builder = ArcApplication.createBuilder();
        builder.withMongoDB({ client: context.client, databaseNameResolver: tenant => `${context.name}_${tenant}`,
            eventStoreDatabaseNameResolver: eventStore, readModels: [TaskRecord] });
        application = await builder.build();
        await inScope(context.context('acme'), async tasks => {
            await tasks.native.insertMany([task(a, 'a'), task(b, 'b'), task(c, 'c')].map(_ => tasks.codec.serialize(_)));
            await tasks.native.db.collection(`${tasks.native.collectionName}~staging`)
                .insertMany([task(b, 'b in staging'), task(d, 'd')].map(_ => tasks.codec.serialize(_)));
            await context.client.db(eventStore('acme~staging')).collection('branch-tombstones')
                .insertOne({ suffix: 'staging', container: tasks.native.collectionName, key: c });
        });
    });
    afterEach(async () => {
        try { await application.dispose(); }
        finally {
            try {
                await context.client.db(`${context.name}_acme`).dropDatabase();
                await context.client.db(eventStore('acme~staging')).dropDatabase();
                await context.client.db(eventStore('acme')).dropDatabase();
            } finally { await context.client.close(); }
        }
    });

    it('should read the rehearsal on top of production, without what it removed', async () => {
        (titles(await inScope(rehearsing(), tasks => tasks.find()))).should.deep.equal(['a', 'b in staging', 'd']);
        (await inScope(rehearsing(), tasks => tasks.findById(Guid.parse(b))))!.title.should.equal('b in staging');
        should().equal(await inScope(rehearsing(), tasks => tasks.findById(Guid.parse(c))), null);
        const page = await inScope(rehearsing(), tasks => tasks.queryPage({}, { paging: { page: 0, pageSize: 2 },
            sorting: { field: 'title', direction: SortDirection.Descending } }));
        [page.totalItems, page.items.map(_ => _.title)].should.deep.equal([3, ['d', 'b in staging']]);
        (await inScope(rehearsing(), tasks => tasks.find({}, { sort: [['title', -1], ['_id', 1]] }))).map(_ => _.title)
            .should.deep.equal(['d', 'b in staging', 'a']);
        (titles(await inScope(context.context('acme'), tasks => tasks.find()))).should.deep.equal(['a', 'b', 'c']);
    });

    it('should read raw documents in the rehearsal the same way', async () => {
        const collection = await inScope(context.context('acme'), tasks => Promise.resolve(tasks.native.collectionName));
        const raw = new MongoReadModels<Document, object>({ client: context.client, databaseForTenant: tenant => `${context.name}_${tenant}`,
            eventStoreDatabaseNameResolver: eventStore, filterFor: () => ({}) }, collection);
        (await raw.find(rehearsing(), {})).map(_ => _.title as string).sort().should.deep.equal(['a', 'b in staging', 'd']);
        (await raw.page(rehearsing(), {}, { page: 0, pageSize: 10 })).paging.totalItems.should.equal(3);
    });

    it('should read a branch of production on top of production as it was at the fork point, without what the branch removed', async () => {
        const branch = ReadModelOverlay.forBranch('abcdefghij', undefined, 10n);
        await inScope(context.context('acme'), async tasks => {
            // a, b and c were last changed before the fork; e was created in production after it.
            await tasks.native.updateMany({}, { $set: { __lastHandledEventSequenceNumber: 5 } });
            await tasks.native.insertOne({ ...tasks.codec.serialize(task(e, 'e after the fork')), __lastHandledEventSequenceNumber: 12 });
            await tasks.native.db.collection(`${tasks.native.collectionName}~abcdefghij`).insertMany([task(c, 'c in the branch'), task(d, 'd in the branch')]
                .map(_ => tasks.codec.serialize(_)));
            await context.client.db(eventStore('acme')).collection('branch-tombstones~abcdefghij')
                .insertOne({ suffix: 'abcdefghij', container: tasks.native.collectionName, key: a });
        });
        (titles(await inScope(context.context('acme'), tasks => enterReadModelOverlay(branch, () => tasks.find()))))
            .should.deep.equal(['b', 'c in the branch', 'd in the branch']);
    });

    it('should read a branch of the rehearsal on top of the rehearsal as it is now', async () => {
        const branch = ReadModelOverlay.forBranch('abcdefghij', 'Staging', 10n);
        await inScope(context.context('acme'), async tasks => {
            await tasks.native.db.collection(`${tasks.native.collectionName}~staging~abcdefghij`).insertOne(tasks.codec.serialize(task(a, 'a in the branch')));
            await context.client.db(eventStore('acme~staging')).collection('branch-tombstones~abcdefghij')
                .insertOne({ suffix: 'staging~abcdefghij', container: tasks.native.collectionName, key: d });
        });
        (titles(await inScope(context.context('acme'), tasks => enterReadModelOverlay(branch, () => tasks.find()))))
            .should.deep.equal(['a in the branch', 'b in staging']);
    });

    it('should re-read a joined observation on a removal recorded only in the rehearsal\'s tombstones', async () => {
        const scope = application.server.services.createScope(rehearsing());
        try {
            const tasks = await scope.resolve(mongoCollection(TaskRecord));
            const watcher = await scope.resolve(mongoDBWatcher);
            const updates = new ReplaySubject<string[]>(1);
            const subscription = watcher.observe(tasks).join(tasks).select(primary => titles(primary)).subscribe(updates);
            try {
                (await firstValueFrom(updates.pipe(take(1), timeout(10000)))).should.deep.equal(['a', 'b in staging', 'd']);
                // A change stream can replay the setup's writes first; the removal shows in a later snapshot, or the read times out.
                const next = firstValueFrom(updates.pipe(filter(snapshot => !snapshot.includes('a')), take(1), timeout(10000)));
                await context.client.db(eventStore('acme~staging')).collection('branch-tombstones')
                    .insertOne({ suffix: 'staging', container: tasks.native.collectionName, key: a });
                (await next).should.deep.equal(['b in staging', 'd']);
            } finally { subscription.unsubscribe(); }
        } finally { await scope.dispose(); }
    }, 30000);

    it('should observe a removal recorded only in the rehearsal\'s tombstones', async () => {
        const scope = application.server.services.createScope(rehearsing());
        try {
            const tasks = await scope.resolve(mongoCollection(TaskRecord));
            const observation = await tasks.observeIterable();
            const iterator = observation[Symbol.asyncIterator]();
            titles((await iterator.next()).value as TaskRecord[]).should.deep.equal(['a', 'b in staging', 'd']);
            await context.client.db(eventStore('acme~staging')).collection('branch-tombstones')
                .insertOne({ suffix: 'staging', container: tasks.native.collectionName, key: a });
            titles((await iterator.next()).value as TaskRecord[]).should.deep.equal(['b in staging', 'd']);
            await observation.close();
        } finally { await scope.dispose(); }
    });
}));
