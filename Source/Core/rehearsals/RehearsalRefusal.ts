// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.

/** Why a request asking for a rehearsal was refused. */
export enum RehearsalRefusal {
    /** The rehearsal header is not a valid name, for example because it was sent more than once. */
    Malformed = 'Malformed',
    /** The application does not declare the rehearsal. */
    Undeclared = 'Undeclared',
    /** The host verifies forwarded identity and no version 3 proof covers the rehearsal header. */
    NotProven = 'NotProven',
    /** The application does not allow rehearsal switching. */
    SwitchingNotAllowed = 'SwitchingNotAllowed',
    /** The switching policy does not allow the caller to select the rehearsal. */
    NotPermitted = 'NotPermitted'
}
