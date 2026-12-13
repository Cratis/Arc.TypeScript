// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import { enterReadModelOverlay, productionRehearsalContext, ReadModelOverlay, Rehearsals, Severity } from '@cratis/arc.core';
import type { ExecutionContext } from '@cratis/arc.core';
import { Binary, Long, MongoClient } from 'mongodb';
import { idsOfRemovedKeys, MongoReadModelOverlay } from '../overlays/MongoReadModelOverlay.js';

const context = (tenantId: string, rehearsal?: string): ExecutionContext => ({ tenantId, principal: undefined, correlationId: 'c',
    signal: new AbortController().signal, allowedSeverity: Severity.Warning,
    rehearsal: rehearsal === undefined ? productionRehearsalContext
        : { ...productionRehearsalContext, rehearsal: new Rehearsals([{ name: 'Staging' }]).get(rehearsal) } });
const located = (overlay: MongoReadModelOverlay) => overlay.layers.map(layer =>
    [layer.collection.collectionName, layer.tombstones.dbName, layer.tombstones.collectionName]);

describe('when building the read model overlay of a rehearsal', () => {
    const client = new MongoClient('mongodb://127.0.0.1:1', { serverSelectionTimeoutMS: 1 });
    const production = client.db('Orders+acme').collection('Tasks');
    const databases = { eventStoreDatabase: (namespace: string) => `Orders+es+${namespace}` };
    let overlay: MongoReadModelOverlay;
    let unlocated: unknown;
    beforeEach(() => {
        overlay = MongoReadModelOverlay.for(context('acme', 'Staging'), production, client, databases)!;
        try { MongoReadModelOverlay.for(context('acme', 'Staging'), production, client, { eventStoreDatabase: () => undefined }); }
        catch (error) { unlocated = error; }
    });
    afterAll(() => client.close());
    it('should read nothing on top of production in production', () =>
        (MongoReadModelOverlay.for(context('acme'), production, client, databases) === undefined).should.be.true);
    it('should read the rehearsal\'s collection next to production\'s and its removals from its own event store database', () =>
        located(overlay).should.deep.equal([['Tasks~staging', 'Orders+es+acme~staging', 'branch-tombstones']]));
    it('should address the default tenant as Chronicle\'s default namespace', () =>
        MongoReadModelOverlay.for(context('default', 'Staging'), production, client, databases)!.tombstones[0]!.dbName.should.equal('Orders+es+Default~staging'));
    it('should refuse to read a rehearsal whose removals it cannot locate', () => (unlocated as Error).message.should.contain('eventStoreDatabaseNameResolver'));
    it('should drop the removed documents from production and keep the rehearsal\'s version of each', () => overlay.pipeline([['k']]).should.deep.equal([
        { $match: { _id: { $nin: ['k'] } } },
        { $set: { __cratisOverlayLayer: 1 } },
        { $unionWith: { coll: 'Tasks~staging', pipeline: [{ $set: { __cratisOverlayLayer: 0 } }] } },
        { $sort: { _id: 1, __cratisOverlayLayer: 1 } },
        { $group: { _id: '$_id', __cratisOverlayDocument: { $first: '$$ROOT' } } },
        { $replaceWith: '$__cratisOverlayDocument' },
        { $unset: '__cratisOverlayLayer' }]));
});

describe('when building the read model overlay of a branch of production', () => {
    const client = new MongoClient('mongodb://127.0.0.1:1', { serverSelectionTimeoutMS: 1 });
    const production = client.db('Orders+acme').collection('Tasks');
    const branch = ReadModelOverlay.forBranch('abcdefghij', undefined, 42n);
    let overlay: MongoReadModelOverlay;
    beforeEach(() => {
        overlay = enterReadModelOverlay(branch, () =>
            MongoReadModelOverlay.for(context('acme'), production, client, { eventStoreDatabase: namespace => `Orders+es+${namespace}` })!);
    });
    afterAll(() => client.close());
    it('should read the branch\'s collection and its removals from production\'s event store database', () =>
        located(overlay).should.deep.equal([['Tasks~abcdefghij', 'Orders+es+acme', 'branch-tombstones~abcdefghij']]));
    it('should read production as it was at the fork point', () => overlay.pipeline([[]])[0]!.should.deep.equal(
        { $match: { $or: [{ __lastHandledEventSequenceNumber: { $exists: false } }, { __lastHandledEventSequenceNumber: { $lte: Long.fromBigInt(42n) } }] } }));
});

describe('when building the read model overlay of a branch of a rehearsal', () => {
    const client = new MongoClient('mongodb://127.0.0.1:1', { serverSelectionTimeoutMS: 1 });
    const production = client.db('Orders+acme').collection('Tasks');
    let overlay: MongoReadModelOverlay;
    beforeEach(() => {
        overlay = MongoReadModelOverlay.for(context('acme'), production, client, { eventStoreDatabase: namespace => `Orders+es+${namespace}` },
            ReadModelOverlay.forBranch('abcdefghij', 'Staging', 42n))!;
    });
    afterAll(() => client.close());
    it('should read the branch, then the rehearsal, with their removals in the rehearsal\'s event store database', () => located(overlay).should.deep.equal([
        ['Tasks~staging~abcdefghij', 'Orders+es+acme~staging', 'branch-tombstones~abcdefghij'],
        ['Tasks~staging', 'Orders+es+acme~staging', 'branch-tombstones']]));
    it('should hide what a layer removed from the layers below it only', () => overlay.pipeline([['b'], ['r']]).slice(0, 4).should.deep.equal([
        { $match: { _id: { $nin: ['b', 'r'] } } },
        { $set: { __cratisOverlayLayer: 2 } },
        { $unionWith: { coll: 'Tasks~staging~abcdefghij', pipeline: [{ $set: { __cratisOverlayLayer: 0 } }] } },
        { $unionWith: { coll: 'Tasks~staging', pipeline: [{ $match: { _id: { $nin: ['b'] } } }, { $set: { __cratisOverlayLayer: 1 } }] } }]));
});

describe('when turning removed keys into document ids', () => {
    let ids: unknown[];
    beforeEach(() => { ids = idsOfRemovedKeys(['00112233-4455-6677-8899-aabbccddeeff', '42', 'order-1', 'order-1']); });
    it('should match each key as stored, a Guid as a standard UUID and a number as a number', () => {
        ids.length.should.equal(5);
        const uuid = ids[1] as Binary;
        [uuid.sub_type, Buffer.from(uuid.buffer).toString('hex')].should.deep.equal([Binary.SUBTYPE_UUID, '00112233445566778899aabbccddeeff']);
        [ids[0], ids[2], ids[3], ids[4]].should.deep.equal(['00112233-4455-6677-8899-aabbccddeeff', '42', 42, 'order-1']);
    });
});
