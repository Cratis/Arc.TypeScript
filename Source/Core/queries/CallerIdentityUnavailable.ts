// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.

/** Thrown when a caller-identity parameter cannot be filled; the query is unauthorized, never a server failure. */
export class CallerIdentityUnavailable extends Error {
    constructor() { super('The caller identity is unavailable'); this.name = 'CallerIdentityUnavailable'; }
}
