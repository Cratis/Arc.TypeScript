// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import { enterReadModelOverlay, productionRehearsalContext, ReadModelOverlay, Rehearsals, Severity, SortDirection } from '@cratis/arc.core';
import type { ExecutionContext } from '@cratis/arc.core';
import { field, Guid } from '@cratis/fundamentals';
import { afterAll, beforeAll, describe, it, should } from 'vitest';
import { Pool } from 'pg';
import postgres from 'postgres';
import { drizzle as nodePostgres } from 'drizzle-orm/node-postgres';
import { drizzle as postgresJs } from 'drizzle-orm/postgres-js';
import { pgTable, text } from 'drizzle-orm/pg-core';
import { guidCodec } from '../../ColumnCodec.js';
import { pgColumn } from '../../columns.js';
import { DrizzleDialect } from '../../DrizzleDialect.js';
import { DrizzleReadModels } from '../../DrizzleReadModels.js';
import type { DrizzleDatabase } from '../../DrizzleDatabase.js';
import { chronicleSuffixedName } from '../../overlays/chronicleSuffixedName.js';

should();
class Account {
    @field(Guid) id!: Guid;
    @field(String) name!: string;
}
const accounts = pgTable('accounts', { id: pgColumn(guidCodec(DrizzleDialect.PostgreSQL))('id').primaryKey(), name: text('name').notNull() });
const [a, b, c, d, e] = ['a', 'b', 'c', 'd', 'e'].map(letter => `00000000-0000-0000-0000-00000000000${letter}`);
const names = (list: Account[]) => list.map(account => account.name).sort();
const context = (rehearsal?: string): ExecutionContext => ({ correlationId: 'c', principal: undefined, tenantId: 'acme',
    signal: new AbortController().signal, allowedSeverity: Severity.Warning, rehearsal: rehearsal === undefined ? productionRehearsalContext
        : { ...productionRehearsalContext, rehearsal: new Rehearsals([{ name: 'Staging' }]).get(rehearsal) } });

describe('when reading PostgreSQL read models through an overlay', () => {
    const suffix = crypto.randomUUID().replaceAll('-', '').slice(0, 8);
    // Chronicle's event store databases: {database}+es+{event store}+{namespace}, a rehearsal's followed by ~{rehearsal}.
    const eventStore = `arc_test+es+Orders${suffix}+acme`;
    const databases = { acme: eventStore, 'acme~staging': chronicleSuffixedName(eventStore, 'staging', DrizzleDialect.PostgreSQL) } as Record<string, string>;
    let admin: Pool;
    let pool: Pool;
    let client: ReturnType<typeof postgres>;
    const eventStores = new Map<string, Pool>();
    beforeAll(async () => {
        if (!process.env.ARC_POSTGRES_TEST_URI) throw new Error('ARC_POSTGRES_TEST_URI is required');
        admin = new Pool({ connectionString: process.env.ARC_POSTGRES_TEST_URI });
        pool = admin;
        client = postgres(process.env.ARC_POSTGRES_TEST_URI);
        await pool.query(`
            create table accounts (id uuid primary key, name text not null, "__lastHandledEventSequenceNumber" bigint);
            insert into accounts values ('${a}', 'a', 1), ('${b}', 'b', 2), ('${c}', 'c', 3), ('${e}', 'e after the fork', 12);
            create table "accounts~staging" (id uuid primary key, name text not null, "__lastHandledEventSequenceNumber" bigint);
            insert into "accounts~staging" values ('${b}', 'b in staging', 5), ('${d}', 'd', 6);
            create table "accounts~abcdefghij" (id uuid primary key, name text not null, "__lastHandledEventSequenceNumber" bigint);
            insert into "accounts~abcdefghij" values ('${c}', 'c in the branch', 11);`);
        for (const [namespace, database] of Object.entries(databases)) {
            await admin.query(`create database "${database}"`);
            const eventStorePool = new Pool({ connectionString: process.env.ARC_POSTGRES_TEST_URI, database });
            eventStores.set(namespace, eventStorePool);
        }
        const tombstones = (table: string) => `create table "${table}" ("Suffix" text not null, "Container" text not null, "Key" text not null)`;
        await eventStores.get('acme~staging')!.query(`${tombstones('BranchTombstones')};
            insert into "BranchTombstones" values ('staging', 'accounts', '${c}'), ('staging', 'accounts#splice', '${a}')`);
        await eventStores.get('acme')!.query(`${tombstones('BranchTombstones~abcdefghij')};
            insert into "BranchTombstones~abcdefghij" values ('abcdefghij', 'accounts', '${a}')`);
    });
    afterAll(async () => {
        try {
            await pool.query('drop table accounts, "accounts~staging", "accounts~abcdefghij"');
            for (const eventStorePool of eventStores.values()) await eventStorePool.end();
            for (const database of Object.values(databases)) await admin.query(`drop database if exists "${database}"`);
        } finally {
            await admin.end();
            await client.end();
        }
    });
    const models = (database: DrizzleDatabase, execution: ExecutionContext, tombstones = true) =>
        new DrizzleReadModels(database, accounts, Account, 100, undefined, undefined, undefined, undefined, { context: execution,
            tombstonesDatabase: tombstones ? namespace => eventStores.has(namespace) ? nodePostgres(eventStores.get(namespace)!) : undefined : undefined });

    for (const driver of ['node-postgres', 'postgres-js'] as const) {
        it(`should read a rehearsal over production, without what it removed, through ${driver}`, async () => {
            const database = driver === 'node-postgres' ? nodePostgres(pool) : postgresJs(client);
            const staging = models(database, context('Staging'));
            names(await staging.find(undefined)).should.deep.equal(['a', 'b in staging', 'd', 'e after the fork']);
            should().equal(await staging.findById(c!), null);
            (await staging.findById(b!))!.name.should.equal('b in staging');
            const page = await staging.queryPage(undefined, { paging: { page: 0, pageSize: 2 }, sorting: { field: 'name', direction: SortDirection.Ascending } });
            [page.totalItems, page.items.map(account => account.name)].should.deep.equal([4, ['a', 'b in staging']]);
            names(await models(database, context()).find(undefined)).should.deep.equal(['a', 'b', 'c', 'e after the fork']);
        });
    }

    it('should read a branch of production over production at the fork point, without what the branch removed', async () =>
        names(await enterReadModelOverlay(ReadModelOverlay.forBranch('abcdefghij', undefined, 10n), () => models(nodePostgres(pool), context()).find(undefined)))
            .should.deep.equal(['b', 'c in the branch']));

    it('should read a branch of a rehearsal over the rehearsal as it is now', async () =>
        names(await enterReadModelOverlay(ReadModelOverlay.forBranch('abcdefghij', 'Staging', 10n), () => models(nodePostgres(pool), context()).find(undefined)))
            .should.deep.equal(['a', 'b in staging', 'd', 'e after the fork']));

    it('should read the rehearsal\'s table before Chronicle has prepared its event store database', async () =>
        names(await models(nodePostgres(pool), context('Staging'), false).find(undefined)).should.deep.equal(['a', 'b in staging', 'c', 'd', 'e after the fork']));
});
