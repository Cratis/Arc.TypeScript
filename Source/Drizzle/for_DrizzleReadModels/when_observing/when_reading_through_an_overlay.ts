// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import { enterReadModelOverlay, ReadModelOverlay } from '@cratis/arc.core';
import { drizzle } from 'drizzle-orm/pg-proxy';
import { pgTable, text } from 'drizzle-orm/pg-core';
import { vi } from 'vitest';
import { DrizzleChangeNotifications } from '../../DrizzleChangeNotifications.js';
import { DrizzleReadModels } from '../../DrizzleReadModels.js';
import { Listener, managerFor } from '../../for_PostgreSQLObservationManager/given/a_manager.js';
import { Item, sqlite_read_models_with_layers } from '../../for_DrizzleReadModelOverlay/given/sqlite_read_models_with_layers.js';

const items = pgTable('items', { id: text('id').primaryKey(), title: text('title').notNull() });
const branch = 'items~staging~abcdefghij';
const rehearsal = 'items~staging';
const names = ['items', rehearsal, branch];

const tableIdentity = (native: sqlite_read_models_with_layers['readModels'], identifier: unknown) => {
    const name = names.find(candidate => identifier === `"${candidate}"`);
    if (!name || !native.exec('select name from sqlite_master where name = ?', [name]).length) return [];
    return [{ oid: String(names.indexOf(name) + 1), key: `app."${name}"`, database: 'arc', kind: 'r', schema: 'app' }];
};

describe('when a Drizzle observation reads through an overlay', () => {
    const fixture = new sqlite_read_models_with_layers();
    let listener: Listener;
    let manager: ReturnType<typeof managerFor>;
    let models: DrizzleReadModels<Item>;
    let titles: string[];
    let errors: Error[];

    beforeEach(async () => {
        await fixture.establish();
        fixture.readModels.run(`create table "${branch}" (id text primary key, title text not null)`);
        // Use the existing fake LISTEN connection and let SQLite execute the snapshot queries.
        const database = drizzle(async (statement, params, method) => {
            const native = fixture.readModels;
            if (statement.includes('information_schema.columns')) return { rows: [] };
            if (statement.includes('information_schema.tables')) {
                const rows = native.exec('select name from sqlite_master where type = \'table\'')[0]!.values;
                return { rows: rows.flatMap(([name]) => params.includes(name) ? [{ name }] : []) };
            }
            if (statement.includes('pg_catalog.to_regclass')) return { rows: tableIdentity(native, params[0]) };
            if (method !== 'all') throw new Error(`Unexpected query: ${statement}`);
            return { rows: native.exec(statement, params)[0]?.values ?? [] };
        });
        listener = new Listener();
        manager = managerFor(() => listener);
        models = new DrizzleReadModels(database, items, Item, 100, undefined, {
            notifications: new DrizzleChangeNotifications(new Map(), false), tenant: 'acme', postgresql: manager
        }, undefined, undefined, { context: fixture.context() });
        titles = [];
        errors = [];
    });

    afterEach(async () => {
        await models?.[Symbol.asyncDispose]();
        await manager?.[Symbol.asyncDispose]();
        fixture.close();
    });

    const observe = async (overlay: ReadModelOverlay) => {
        const observation = enterReadModelOverlay(overlay, () => models.observeById('a'));
        const subscription = observation.subscribe({ next: item => titles.push(item!.title), error: error => errors.push(error) });
        await vi.waitFor(() => titles.should.deep.equal(['a']));
        return subscription;
    };

    const change = (table: string, title: string) => {
        fixture.readModels.run(`insert into "${table}" (id, title) values ('a', ?) on conflict (id) do update set title = excluded.title`, [title]);
        listener.notification?.('arc_changes', `app."${table}"`);
    };

    for (const table of [branch, rehearsal]) {
        it(`should refresh when only ${table} changes`, async () => {
            const subscription = await observe(ReadModelOverlay.forBranch('abcdefghij', 'Staging', undefined));
            change(table, 'changed in a layer');
            await vi.waitFor(() => titles.should.deep.equal(['a', 'changed in a layer']));
            subscription.unsubscribe();
            await vi.waitFor(() => listener.closeCount.should.equal(1));
        });
    }

    it('should keep refreshing from the base and remaining layer when the branch table is missing', async () => {
        fixture.readModels.run(`drop table "${branch}"`);
        await observe(ReadModelOverlay.forBranch('abcdefghij', 'Staging', undefined));
        change('items', 'changed in production');
        await vi.waitFor(() => titles.should.deep.equal(['a', 'changed in production']));
        change(rehearsal, 'changed in the rehearsal');
        await vi.waitFor(() => titles.should.deep.equal(['a', 'changed in production', 'changed in the rehearsal']));
        errors.should.have.lengthOf(0);
    });

    it('should refresh only for base changes outside an overlay', async () => {
        await observe(ReadModelOverlay.production);
        change(rehearsal, 'changed in the rehearsal');
        await new Promise<void>(resolve => setImmediate(resolve));
        titles.should.deep.equal(['a']);
        change('items', 'changed in production');
        await vi.waitFor(() => titles.should.deep.equal(['a', 'changed in production']));
    });
});
