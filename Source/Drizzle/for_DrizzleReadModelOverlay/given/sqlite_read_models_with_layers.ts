// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import { productionRehearsalContext, Rehearsals, Severity } from '@cratis/arc.core';
import type { ExecutionContext } from '@cratis/arc.core';
import { field } from '@cratis/fundamentals';
import { key } from '@cratis/arc.core';
import initSqlJs from 'sql.js';
import type { Database } from 'sql.js';
import { drizzle } from 'drizzle-orm/sql-js';
import { integer, sqliteTable, text } from 'drizzle-orm/sqlite-core';
import { DrizzleReadModels } from '../../DrizzleReadModels.js';

export class Item {
    @field(String) @key() id!: string;
    @field(String) title!: string;
}

export class Line {
    @field(String) order!: string;
    @field(Number) line!: number;
    @field(String) title!: string;
}

export const items = sqliteTable('items', { id: text('id').primaryKey(), title: text('title').notNull() });
// DrizzleReadModels takes the columns marked as the primary key; the database's key is on both.
export const lines = sqliteTable('lines', { order: text('order').primaryKey(), line: integer('line').primaryKey(), title: text('title').notNull() });

/** Read models in SQLite, with production's rows, a rehearsal's and a branch's, and their tombstones in event store databases. */
export class sqlite_read_models_with_layers {
    readModels!: Database;
    eventStores = new Map<string, Database>();
    opened: string[] = [];

    async establish(): Promise<void> {
        const SQL = await initSqlJs();
        this.readModels = new SQL.Database();
        const tombstones = (namespace: string) => {
            const database = new SQL.Database();
            this.eventStores.set(namespace, database);
            return database;
        };
        this.readModels.run(`
            create table items (id text primary key, title text not null, __lastHandledEventSequenceNumber integer);
            insert into items values ('a', 'a', 1), ('b', 'b', 2), ('c', 'c', 3), ('e', 'e after the fork', 12);
            create table "items~staging" (id text primary key, title text not null, __lastHandledEventSequenceNumber integer);
            insert into "items~staging" values ('b', 'b in staging', 5), ('d', 'd', 6);
            create table "items~abcdefghij" (id text primary key, title text not null, __lastHandledEventSequenceNumber integer);
            insert into "items~abcdefghij" values ('c', 'c in the branch', 11);
            create table lines ("order" text not null, line integer not null, title text not null, __compositeKey text, primary key ("order", line));
            insert into lines values ('o1', 1, 'o1/1', '~k1:o1:1'), ('o1', 2, 'o1/2', '~k1:o1:2');
            create table "lines~staging" ("order" text not null, line integer not null, title text not null, __compositeKey text, primary key ("order", line));`);
        const tombstoneTable = (name: string) => `create table "${name}" ("Suffix" text not null, "Container" text not null, "Key" text not null)`;
        const staging = tombstones('acme~staging');
        staging.run(tombstoneTable('BranchTombstones'));
        staging.run(`insert into "BranchTombstones" values ('staging', 'items', 'c'), ('staging', 'items#splice', 'a'), ('staging', 'lines', '~k1:o1:2'), ('other', 'items', 'a')`);
        const production = tombstones('acme');
        production.run(tombstoneTable('BranchTombstones~abcdefghij'));
        production.run(`insert into "BranchTombstones~abcdefghij" values ('abcdefghij', 'items', 'a')`);
    }

    context(rehearsal?: string): ExecutionContext {
        return { correlationId: 'c', principal: undefined, tenantId: 'acme', signal: new AbortController().signal, allowedSeverity: Severity.Warning,
            rehearsal: rehearsal === undefined ? productionRehearsalContext
                : { ...productionRehearsalContext, rehearsal: new Rehearsals([{ name: 'Staging' }]).get(rehearsal) } };
    }

    models<T extends object>(type: new () => T, table: typeof items | typeof lines, context: ExecutionContext, withTombstones = true): DrizzleReadModels<T> {
        return new DrizzleReadModels(drizzle(this.readModels), table, type, 100, undefined, undefined, undefined, undefined, {
            context, tombstonesDatabase: withTombstones ? namespace => {
                this.opened.push(namespace);
                const database = this.eventStores.get(namespace);
                return database ? drizzle(database) : undefined;
            } : undefined });
    }

    close(): void {
        this.readModels.close();
        for (const database of this.eventStores.values()) database.close();
    }
}
