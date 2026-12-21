// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import { argument, callerIdentity, readModel, query } from '@cratis/arc.core';

@readModel()
export class Mine {
    @query(argument('filter', String), callerIdentity('caller_id', 'id'), callerIdentity('CALLER_NAME', 'userName'))
    static current(filter: string, callerId: string, callerName: string): string[] { return [filter, callerId, callerName]; }
}
