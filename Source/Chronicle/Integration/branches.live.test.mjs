// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import assert from 'node:assert/strict';
import process from 'node:process';
import { randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import { setInterval, clearInterval } from 'node:timers';
import { test } from 'node:test';
import { ArcApplication, currentReadModelOverlay, productionRehearsalContext, Severity } from '@cratis/arc.core';
import { MongoCollection } from '@cratis/arc.mongodb';
import { BranchLease, BranchStatus } from '@cratis/chronicle/branches';
import { MongoClient } from 'mongodb';
import { BranchCannotStartInABranch, ChronicleBranches } from '../dist/index.js';
import { AddBranchItem, BranchItem, BranchItemAdded, BranchItemRemoved, RemoveBranchItem } from '../dist/Integration/BranchArtifacts.js';

const connectionString = process.env.ARC_CHRONICLE_TEST_URL;
if (!connectionString) throw new Error('ARC_CHRONICLE_TEST_URL is required; do not silently skip the kernel suite');
const mongoUrl = process.env.ARC_CHRONICLE_TEST_MONGO_URL;
if (!mongoUrl) throw new Error('ARC_CHRONICLE_TEST_MONGO_URL is required to read the branch read models');
// Keep the test runner alive while an SDK observation waits on an unreferenced gRPC stream.
const keepAlive = setInterval(() => {}, 1000);
// MongoDB database names are at most 63 bytes: {store}+es+{tenant}~{rehearsal}.
const storeName = `ArcTsBranches${randomUUID().replaceAll('-', '').slice(0, 12)}`;
const tenant = `Branches${randomUUID().replaceAll('-', '').slice(0, 8)}`;
const mongo = new MongoClient(mongoUrl, { directConnection: true });
await mongo.connect();
const builder = ArcApplication.createBuilder({ development: true, rehearsals: [{ name: 'Staging' }] });
builder.withChronicle({ connectionString, eventStore: storeName });
builder.add(AddBranchItem, RemoveBranchItem, BranchItemAdded, BranchItemRemoved, BranchItem);
const application = await builder.build();
const lease = new BranchLease(4 * 60 * 60 * 1000, 24 * 60 * 60 * 1000);

const execution = rehearsal => ({ tenantId: tenant, principal: undefined, correlationId: randomUUID(), signal: new globalThis.AbortController().signal,
    allowedSeverity: Severity.Warning, rehearsal: rehearsal === undefined ? productionRehearsalContext
        : { ...productionRehearsalContext, rehearsal: application.server.switching.rehearsals.get(rehearsal) } });
async function inScope(context, work) {
    const scope = application.server.services.createScope(context);
    try { return await application.server.runInScope(scope, () => work(scope)); }
    finally { await scope.dispose(); }
}
const run = async (context, command, body) => {
    const result = await application.server.executeCommand(command, body, context);
    assert.equal(result.isSuccess, true, JSON.stringify(result));
};
const items = context => {
    const database = mongo.db(`${storeName}+${tenant}`);
    return new MongoCollection(database.collection(BranchItem.readModelId), database, BranchItem, context,
        { eventStoreDatabase: namespace => `${storeName}+es+${namespace}` });
};
const names = list => list.map(item => item.name).sort();
async function eventually(read, expected, message) {
    let actual;
    for (let attempt = 0; attempt < 60; attempt++) {
        actual = await read();
        if (JSON.stringify(actual) === JSON.stringify(expected)) return;
        await delay(250);
    }
    assert.deepEqual(actual, expected, message);
}

try {
    await test('branches through Arc against a Chronicle kernel', async () => {
        const production = execution();
        const [a, b, c, d] = ['a', 'b', 'c', 'd'].map(name => `${name}-${randomUUID()}`);
        await run(production, 'AddBranchItem', { id: a, name: 'a' });
        await run(production, 'AddBranchItem', { id: b, name: 'b' });
        await eventually(async () => names(await items(production).find()), ['a', 'b'], 'production projects its read models');

        const branchId = randomUUID();
        const branch = await inScope(production, async scope =>
            (await scope.resolve(ChronicleBranches)).start('Simulation', branchId, lease, { tags: ['pricing'] }));
        assert.equal(branch.origin, 'Main', 'a branch started in production is a branch of production');
        assert.deepEqual(branch.tags, ['pricing']);
        assert.equal(branch.id.value, branchId, 'the branch keeps the id the application supplied');

        // Production changes after the fork point; the branch keeps seeing production as it was.
        await run(production, 'AddBranchItem', { id: b, name: 'b after the fork' });
        await run(production, 'AddBranchItem', { id: d, name: 'd' });
        await eventually(async () => names(await items(production).find()), ['a', 'b after the fork', 'd'], 'production moves on');

        await inScope(production, async scope => {
            const branches = await scope.resolve(ChronicleBranches);
            const found = await branches.get('Simulation', branchId);
            assert.ok(found, 'the branch is found by its name and id');
            await branches.enter(found, async () => {
                await run(production, 'AddBranchItem', { id: c, name: 'c' });
                await run(production, 'RemoveBranchItem', { id: a });
                assert.equal(currentReadModelOverlay().forkPoint, found.forkPoint.value, 'a branch of production reads at its fork point');
                await assert.rejects(branches.start('Simulation', randomUUID(), lease), BranchCannotStartInABranch,
                    'work in a branch cannot start another branch');
            });
            await branches.enter(found, () => eventually(async () => names(await items(production).find()), ['b', 'c'],
                'the branch reads its own read models over production at the fork point, without what it removed'));
            const store = await found.getEventStore();
            assert.equal((await store.eventLog.getForEventSourceIdAndEventTypes(c, [BranchItemAdded])).length, 1, 'the command appended to the branch');
        });
        await eventually(async () => names(await items(production).find()), ['a', 'b after the fork', 'd'], 'production does not see the branch');

        const rehearsal = execution('Staging');
        await run(rehearsal, 'AddBranchItem', { id: d, name: 'd in staging' });
        await eventually(async () => names(await items(rehearsal).find()), ['a', 'b after the fork', 'd in staging'], 'the rehearsal reads over production');
        const rehearsalBranchId = randomUUID();
        const rehearsalBranch = await inScope(rehearsal, async scope =>
            (await scope.resolve(ChronicleBranches)).start('Simulation', rehearsalBranchId, lease));
        assert.equal(rehearsalBranch.origin.toLowerCase(), 'staging', 'a branch started in a rehearsal is a branch of the rehearsal');
        assert.ok(rehearsalBranch.namespace.value.startsWith(`${tenant}~staging~`), rehearsalBranch.namespace.value);
        await inScope(rehearsal, async scope => {
            const branches = await scope.resolve(ChronicleBranches);
            await branches.enter(rehearsalBranch, async () => {
                await run(rehearsal, 'RemoveBranchItem', { id: b });
                await eventually(async () => names(await items(rehearsal).find()), ['a', 'd in staging'],
                    'a branch of a rehearsal reads the rehearsal as it is now, without what the branch removed');
            });
            const renewed = await rehearsalBranch.renew();
            assert.equal(renewed.status, BranchStatus.Active, 'a renewed branch is active');
            const discarded = await rehearsalBranch.discard();
            assert.equal(discarded.status, BranchStatus.Discarded, 'a discarded branch ends');
        });

        const merged = await inScope(production, async scope => (await (await scope.resolve(ChronicleBranches)).get('Simulation', branchId)).merge());
        assert.equal(merged.status, BranchStatus.Merged, 'merging ends the branch');
        await eventually(async () => names(await items(production).find()), ['b after the fork', 'c', 'd'], 'merging appends the branch\'s events to production');
    });
} finally {
    clearInterval(keepAlive);
    await application.dispose();
    await mongo.close();
}
