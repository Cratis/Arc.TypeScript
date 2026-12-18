// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import type { HubRequest } from './HubRequest.js';

/** An initial subscription targets only the SSE connection opened by its own request. */
export interface InitialSseSubscription {
    readonly queryId: string;
    readonly revision: number | undefined;
    readonly request: HubRequest;
    /** The request was not valid, but names a query that reads the caller's identity; it is refused or rejected once the caller is known. */
    readonly unvalidated?: true;
}
