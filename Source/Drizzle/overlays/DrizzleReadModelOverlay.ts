// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import { currentReadModelOverlay, isCompositeKey } from '@cratis/arc.core';
import type { ExecutionContext, ReadModelOverlay, ReadModelOverlayLayer } from '@cratis/arc.core';
import { aliasedTable, getTableColumns, getTableName, is, sql, Subquery } from 'drizzle-orm';
import type { Column, SQL, Table } from 'drizzle-orm';
import { PgTable } from 'drizzle-orm/pg-core';
import { SQLiteTable } from 'drizzle-orm/sqlite-core';
import type { DrizzleDatabase } from '../DrizzleDatabase.js';
import { DrizzleDialect } from '../DrizzleDialect.js';
import { postgresqlRows } from '../PostgreSQLTableIdentity.js';
import { primaryKeyColumns } from '../primaryKeyColumns.js';
import { chronicleSuffixedName } from './chronicleSuffixedName.js';

/** The table Chronicle keeps the removals of a rehearsal or branch in, with the event store data of the layer. */
export const tombstonesTableName = 'BranchTombstones';
/** The column Chronicle keeps the canonical encoding of a composite key in. */
export const compositeKeyColumn = '__compositeKey';
/** The column Chronicle stamps a row with: the sequence number of the last event it handled. */
export const lastHandledEventSequenceNumberColumn = '__lastHandledEventSequenceNumber';
const rowAlias = '__cratis_overlay_row';
const nearerAlias = '__cratis_overlay_nearer';
const largestBigInt = 9223372036854775807n;

/** Opens the event store database of a Chronicle namespace, where Chronicle keeps what a rehearsal or branch removed. */
export type DrizzleTombstonesDatabase = (namespace: string, context: ExecutionContext) =>
    DrizzleDatabase | undefined | Promise<DrizzleDatabase | undefined>;

/** What a read needs to read through an overlay. */
export interface DrizzleOverlaySettings {
    /** The execution the read runs for: its tenant and rehearsal. */
    readonly context: ExecutionContext;
    /** Opens the event store database of a namespace; without it, rows a rehearsal or branch removed stay visible. */
    readonly tombstonesDatabase?: DrizzleTombstonesDatabase;
    /** The value of a removed key in the single key column; undefined when the key cannot be one. */
    readonly keyValue?: (key: string) => unknown;
}

type Row = Record<string, unknown>;

function dialectOf(table: Table): DrizzleDialect | undefined {
    if (is(table, PgTable)) return DrizzleDialect.PostgreSQL;
    if (is(table, SQLiteTable)) return DrizzleDialect.SQLite;
    return undefined;
}

async function query(database: DrizzleDatabase, dialect: DrizzleDialect, statement: SQL): Promise<Row[]> {
    if (dialect === DrizzleDialect.PostgreSQL)
        return postgresqlRows(await (database as { execute(query: SQL): Promise<unknown> }).execute(statement));
    return await (database as { all(query: SQL): Row[] | Promise<Row[]> }).all(statement);
}

const list = (values: readonly unknown[]): SQL => sql.join(values.map(value => sql`${value}`), sql`, `);

/** Whether a failure means a database or table Chronicle has not prepared yet. */
function isMissing(error: unknown): boolean {
    for (let current: unknown = error; current; current = (current as { cause?: unknown }).cause) {
        const { code, message } = current as { code?: unknown; message?: unknown };
        if (code === '42P01' || code === '3D000') return true;
        if (typeof message === 'string' && /no such table/i.test(message)) return true;
    }
    return false;
}

/**
 * Reads a Drizzle read-model table through a rehearsal or branch on top of production's, as Arc on .NET overlays an Entity
 * Framework Core query. Chronicle keeps the rows of a layer in a table of its own next to production's, `{table}~{suffix}`,
 * created the first time it projects into it, and what the layer removed in `BranchTombstones` with the layer's event store
 * data. A read selects from a derived table instead of the read model's table: each layer's rows, nearest first, that no
 * nearer layer has a row for and no nearer layer removed, then production's rows none of the layers has or removed
 * (`UNION ALL ... NOT EXISTS`), and for a branch of production only the rows production had at the fork point. The derived
 * table takes the read model table's name, so the query's own filter, sort, paging and count apply to it unchanged.
 *
 * It is a Drizzle subquery, so only the queries of `DrizzleReadModels` read through it. SQL the application writes, or a
 * query it builds on the database it injects, reads the tables it names.
 */
export class DrizzleReadModelOverlay {
    /**
     * The source a read selects from: the table itself in production, otherwise the derived table of the overlay.
     * @param database - The tenant's read model database.
     * @param table - The read model table.
     * @param settings - The execution and where the removals are.
     * @param overlay - The overlay to read through; that of the current work by default.
     * @throws when the table is in a named schema and the overlay has something to read: the query's own filter names the
     * table with its schema, which a derived table cannot have.
     */
    static async sourceFor(database: DrizzleDatabase, table: Table, settings: DrizzleOverlaySettings,
        overlay: ReadModelOverlay = currentReadModelOverlay(settings.context)): Promise<Table | Subquery> {
        if (overlay.isProduction) return table;
        // Chronicle keeps relational read models in PostgreSQL and SQLite; a MySQL table has no rehearsal or branch to read.
        const dialect = dialectOf(table);
        if (dialect === undefined) return table;
        const name = getTableName(table);
        const layerNames = overlay.layers.map(layer => chronicleSuffixedName(name, layer.suffix, dialect));
        const existing = await this.existingTables(database, dialect, layerNames);
        const removed = await Promise.all(overlay.layers.map(layer => this.removed(dialect, settings, layer, name)));
        const columns = await this.chronicleColumns(database, dialect, [name, ...layerNames.filter(layer => existing.has(layer))]);
        const forkPoint = overlay.forkPoint !== undefined && columns.get(name)?.has(lastHandledEventSequenceNumberColumn) ? overlay.forkPoint : undefined;
        const layers = layerNames.map(layer => existing.has(layer) ? layer : undefined);
        if (layers.every(layer => layer === undefined) && removed.every(keys => !keys.length) && forkPoint === undefined) return table;
        if ((table as unknown as Record<symbol, unknown>)[Symbol.for('drizzle:Schema')] !== undefined)
            throw new Error(`Reading the Drizzle table ${name} through ${overlay.suffixes.join(', ')} needs a table without a schema: ` +
                'a query names a table in a schema with the schema, which a derived table cannot have');
        const compositeKeys = [name, ...layers.filter((layer): layer is string => layer !== undefined)]
            .every(candidate => columns.get(candidate)?.has(compositeKeyColumn));
        return new Subquery(this.derivedTable(table, layers, removed.map(keys => this.removedKeys(table, keys, compositeKeys, settings)), forkPoint),
            getTableColumns(table), name);
    }

    private static async existingTables(database: DrizzleDatabase, dialect: DrizzleDialect, names: readonly string[]): Promise<Set<string>> {
        const rows = await query(database, dialect, dialect === DrizzleDialect.PostgreSQL
            ? sql`select table_name as name from information_schema.tables where table_schema = any(current_schemas(false)) and table_name in (${list(names)})`
            : sql`select name from sqlite_master where type = 'table' and name in (${list(names)})`);
        return new Set(rows.map(row => String(row.name)));
    }

    /** The Chronicle bookkeeping columns, the composite key and the last handled event, of each table that has them. */
    private static async chronicleColumns(database: DrizzleDatabase, dialect: DrizzleDialect, tables: readonly string[]): Promise<Map<string, Set<string>>> {
        const wanted = [compositeKeyColumn, lastHandledEventSequenceNumberColumn];
        const rows = await query(database, dialect, dialect === DrizzleDialect.PostgreSQL
            ? sql`select table_name as name, column_name as col from information_schema.columns where table_schema = any(current_schemas(false)) and column_name in (${list(wanted)}) and table_name in (${list(tables)})`
            : sql`select m.name as name, c.name as col from sqlite_master as m join pragma_table_info(m.name) as c where m.type = 'table' and c.name in (${list(wanted)}) and m.name in (${list(tables)})`);
        const columns = new Map<string, Set<string>>();
        for (const row of rows) {
            const table = String(row.name);
            columns.set(table, (columns.get(table) ?? new Set()).add(String(row.col)));
        }
        return columns;
    }

    /** The keys a layer removed from a table, from the tombstones Chronicle keeps with the layer's event store data. */
    private static async removed(dialect: DrizzleDialect, settings: DrizzleOverlaySettings, layer: ReadModelOverlayLayer, table: string): Promise<string[]> {
        if (!settings.tombstonesDatabase) return [];
        const tenant = settings.context.tenantId;
        const namespace = tenant === undefined || tenant.toLowerCase() === 'default' ? 'Default' : tenant;
        const database = await settings.tombstonesDatabase(layer.eventStoreNamespace(namespace), settings.context);
        if (!database) return [];
        const tombstones = layer.branch === undefined ? tombstonesTableName : chronicleSuffixedName(tombstonesTableName, layer.branch, dialect);
        try {
            const rows = await query(database, dialect, sql`select ${sql.identifier('Key')} as ${sql.identifier('key')} from ${sql.identifier(tombstones)} where ${
                sql.identifier('Suffix')} = ${layer.suffix} and ${sql.identifier('Container')} = ${table}`);
            return rows.map(row => row.key).filter((key): key is string => typeof key === 'string');
        } catch (error) {
            // Until Chronicle has prepared the layer's event store data, the layer has removed nothing.
            if (isMissing(error)) return [];
            throw error;
        }
    }

    private static removedKeys(table: Table, keys: readonly string[], compositeKeys: boolean, settings: DrizzleOverlaySettings): { column?: Column; values: unknown[] }[] {
        const primary = primaryKeyColumns(table);
        const composite: unknown[] = [];
        const single: unknown[] = [];
        for (const key of keys) {
            if (compositeKeys && isCompositeKey(key)) composite.push(key);
            else if (primary.length === 1) {
                let value: unknown;
                try { value = settings.keyValue ? settings.keyValue(key) : key; }
                catch { value = undefined; }
                if (value !== undefined) single.push(value);
            }
        }
        return [...single.length ? [{ column: primary[0]![1], values: single }] : [], ...composite.length ? [{ values: composite }] : []];
    }

    private static derivedTable(table: Table, layers: readonly (string | undefined)[], removed: readonly { column?: Column; values: unknown[] }[][],
        forkPoint: bigint | undefined): SQL {
        const row = aliasedTable(table, rowAlias);
        const nearer = aliasedTable(table, nearerAlias);
        const fields = Object.keys(getTableColumns(table));
        const columns = sql.join(fields.map(field => (row as unknown as Record<string, Column>)[field]!), sql`, `);
        const keyFields = primaryKeyColumns(table).map(([field]) => field);
        if (!keyFields.length) throw new Error(`Reading the Drizzle table ${getTableName(table)} through an overlay needs its primary key`);
        const select = (source: string, nearerLayers: readonly string[], removedBy: readonly { column?: Column; values: unknown[] }[], fork?: bigint): SQL => {
            const conditions: SQL[] = [];
            for (const layer of nearerLayers) {
                const matches = sql.join(keyFields.map(field =>
                    sql`${(nearer as unknown as Record<string, Column>)[field]!} = ${(row as unknown as Record<string, Column>)[field]!}`), sql` and `);
                conditions.push(sql`not exists (select 1 from ${sql.identifier(layer)} as ${sql.identifier(nearerAlias)} where ${matches})`);
            }
            for (const { column, values } of removedBy) {
                // A row without the value, such as one Chronicle has not stamped with its composite key yet, was not removed.
                const field = column
                    ? (row as unknown as Record<string, Column>)[Object.entries(getTableColumns(table)).find(([, candidate]) => candidate === column)![0]]!
                    : sql`${sql.identifier(rowAlias)}.${sql.identifier(compositeKeyColumn)}`;
                const parameters = sql.join(values.map(value => column ? sql`${sql.param(value, column)}` : sql`${value}`), sql`, `);
                conditions.push(sql`(${field} is null or ${field} not in (${parameters}))`);
            }
            if (fork !== undefined) {
                const last = sql`${sql.identifier(rowAlias)}.${sql.identifier(lastHandledEventSequenceNumberColumn)}`;
                conditions.push(sql`(${last} is null or ${last} <= ${sql.raw((fork > largestBigInt ? largestBigInt : fork).toString())})`);
            }
            const from = sql`select ${columns} from ${sql.identifier(source)} as ${sql.identifier(rowAlias)}`;
            return conditions.length ? sql`${from} where ${sql.join(conditions, sql` and `)}` : from;
        };
        const merged = (index: number) => removed.slice(0, index).flat();
        const selects: SQL[] = [];
        layers.forEach((layer, index) => {
            if (layer !== undefined) selects.push(select(layer, layers.slice(0, index).filter((nearerLayer): nearerLayer is string => nearerLayer !== undefined), merged(index)));
        });
        selects.push(select(getTableName(table), layers.filter((layer): layer is string => layer !== undefined), merged(layers.length), forkPoint));
        return sql.join(selects, sql` union all `);
    }
}
