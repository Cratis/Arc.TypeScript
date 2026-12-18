// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.

/** Opt-in provider result with extra display roles. The roles never change authorization. */
export class IdentityDetailsWithRoles<T> {
    constructor(readonly details: T, readonly roles: readonly string[]) {}
}
