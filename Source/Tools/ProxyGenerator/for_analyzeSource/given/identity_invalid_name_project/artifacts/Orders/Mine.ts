// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import { callerIdentity, readModel, query } from '@cratis/arc.core';

@readModel()
export class Mine {
    // The name folds to the parameter's spelling, but registration refuses a name that is not a plain identifier.
    @query(callerIdentity('CALLER-ID', 'id'))
    static current(callerId: string): string[] { return [callerId]; }
}
