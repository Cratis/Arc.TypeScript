// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import { getTableColumns, is } from 'drizzle-orm';
import type { Column, Table } from 'drizzle-orm';
import { getTableConfig as mysqlTableConfig, MySqlTable } from 'drizzle-orm/mysql-core';
import { getTableConfig as pgTableConfig, PgTable } from 'drizzle-orm/pg-core';
import { getTableConfig as sqliteTableConfig, SQLiteTable } from 'drizzle-orm/sqlite-core';

/**
 * The primary key of a table, as field names and columns in declaration order: the columns marked `.primaryKey()`, or
 * those of a composite `primaryKey({ columns })` the table declares.
 */
export function primaryKeyColumns(table: Table): [string, Column][] {
    const columns = Object.entries(getTableColumns(table));
    const marked = columns.filter(([, column]) => column.primary);
    if (marked.length) return marked;
    const config = is(table, PgTable) ? pgTableConfig(table) : is(table, SQLiteTable) ? sqliteTableConfig(table)
        : is(table, MySqlTable) ? mysqlTableConfig(table) : undefined;
    const declared = (config?.primaryKeys[0]?.columns ?? []) as Column[];
    return declared.map(key => columns.find(([, column]) => column === key)).filter((entry): entry is [string, Column] => entry !== undefined);
}
