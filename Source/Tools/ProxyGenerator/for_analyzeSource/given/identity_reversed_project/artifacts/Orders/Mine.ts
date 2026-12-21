// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import { argument, callerIdentity, readModel, query } from '@cratis/arc.core';

@readModel()
export class Mine {
    // The descriptors are filter, userId but the method takes userId first: Arc would inject by position.
    @query(argument('limit', String), callerIdentity('owner', 'id'))
    static current(owner: string, limit: string): string[] { return [owner, limit]; }
}
