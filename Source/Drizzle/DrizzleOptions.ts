// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import { DrizzleDialect } from './DrizzleDialect.js';
import type { ExecutionContext } from '@cratis/arc.core';
import type { Table } from 'drizzle-orm';
import type { DrizzleDatabase } from './DrizzleDatabase.js';
import type { DrizzleObservation } from './DrizzleObservation.js';
import type { PostgreSQLObservationOptions } from './PostgreSQLObservationOptions.js';
import type { DrizzleTombstonesDatabase } from './overlays/DrizzleReadModelOverlay.js';

/** Storage location is selected for each Arc execution, never from a caller-supplied query argument. */
export interface DrizzleOptions {
    dialect: DrizzleDialect;
    /** Only valid for the default tenant; applications own this pool/connection and its disposal. */
    database?: DrizzleDatabase;
    /** Return a tenant-specific pool/connection. The application owns caching and disposal. */
    databaseFactory?: (tenant: string, context: ExecutionContext) => DrizzleDatabase | Promise<DrizzleDatabase>;
    readModels?: readonly { type: new () => object; table: Table }[];
    maxPageSize?: number;
    /**
     * Return the database where Chronicle keeps the event store data of a namespace, which holds what a rehearsal or branch
     * removed (`BranchTombstones`). The namespace is the tenant's, `Default` without one, followed by `~{rehearsal}` for a
     * rehearsal and a branch of it. Chronicle names the database `{database}+es+{event store}+{namespace}`. Return undefined
     * when there is none. Without it, the rows a rehearsal or branch removed stay visible in it. The application owns the
     * connection and its disposal.
     */
    tombstonesDatabase?: DrizzleTombstonesDatabase;
    /** Experimental: opt into in-process announcements or application-owned PostgreSQL triggers. */
    observation?: DrizzleObservation | PostgreSQLObservationOptions;
}
