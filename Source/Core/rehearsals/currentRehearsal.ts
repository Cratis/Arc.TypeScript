// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import { requestContext } from '../execution/RequestContextStore.js';
import { productionRehearsalContext, type RehearsalContext } from './RehearsalContext.js';

/** The rehearsal context of the current request; production with no overrides outside a request. */
export function currentRehearsal(): RehearsalContext {
    return requestContext.getStore()?.rehearsal ?? productionRehearsalContext;
}
