// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import { argument, callerIdentity, readModel, query } from '@cratis/arc.core';

@readModel()
export class Mine {
    @query(argument('filter', String), callerIdentity('owner_key', 'id'))
    static current(filter: string, ownerKey: string): string[] { return [filter, ownerKey]; }
}
