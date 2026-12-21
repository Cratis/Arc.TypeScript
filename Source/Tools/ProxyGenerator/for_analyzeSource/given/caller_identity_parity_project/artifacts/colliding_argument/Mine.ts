// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import { argument, callerIdentity, readModel, query } from '@cratis/arc.core';

@readModel()
export class Mine {
    @query(argument('owner_key', String), callerIdentity('ownerKey', 'id'))
    static current(owner_key: string, ownerKey: string): string[] { return [owner_key, ownerKey]; }
}
