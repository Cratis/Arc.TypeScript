// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import { callerIdentity, readModel, query } from '@cratis/arc.core';

@readModel()
export class Mine {
    @query(callerIdentity('owner', 'id'))
    static #current(owner: string): string[] { return [owner]; }

    static readonly currentMethod = this.#current;
}
