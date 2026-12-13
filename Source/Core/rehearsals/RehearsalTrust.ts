// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.

/** Why the rehearsal context of a request was accepted. */
export enum RehearsalTrust {
    /**
     * The request asked for nothing and runs in production with no overrides, or the work was started by the system in
     * the rehearsal its events belong to, such as a Chronicle reactor delivery.
     */
    Default = 'Default',
    /** The host runs in Development, where tooling may select a rehearsal and send overrides directly. */
    Development = 'Development',
    /** A verified version 3 forwarded identity proof covers the rehearsal and overrides: AuthProxy confirmed them. */
    Proof = 'Proof',
    /** The application's switching policy allowed the caller. */
    Policy = 'Policy'
}
