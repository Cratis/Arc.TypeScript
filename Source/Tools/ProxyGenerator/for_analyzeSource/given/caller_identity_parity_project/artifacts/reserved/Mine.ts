// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import { callerIdentity, readModel, query } from '@cratis/arc.core';

@readModel()
export class Mine {
    @query(callerIdentity('page_size', 'id'))
    static current(pageSize: string): string[] { return [pageSize]; }
}
