// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import type { ArcServer } from '../../ArcServer.js';
import type { Operation } from '../../http/Operation.js';

/**
 * Peek at the untrusted query name of a hub payload and return the registered query when it reads the caller's identity.
 * Nothing else of the payload is trusted or parsed, so an unidentified caller can be refused before it is validated.
 */
export function guardedHubOperation(server: ArcServer, payload: unknown): Operation | undefined {
    if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return undefined;
    const name: unknown = Reflect.get(payload, 'queryName');
    if (typeof name !== 'string') return undefined;
    const operation = server.queryOperation(name);
    return operation?.callerIdentities?.length ? operation : undefined;
}
