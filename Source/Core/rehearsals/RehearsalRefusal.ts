// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import { RehearsalAccess } from './RehearsalAccess.js';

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
    /** The caller does not satisfy the rehearsal's authorization policy, or the rehearsal declares no gate at all. */
    NotPermitted = 'NotPermitted',
    /** The rehearsal is not available to the caller: it holds none of the audiences the rehearsal is available for. */
    NotAvailable = 'NotAvailable'
}

/** The wire form of a refusal: `not-available`, `forbidden`, `switching-not-allowed`, `undeclared` or `not-proven`. */
export type RehearsalRefusalWireForm = 'not-available' | 'forbidden' | 'switching-not-allowed' | 'undeclared' | 'not-proven';

/** The wire form of a refusal. A name that is not valid cannot be declared, so a malformed rehearsal is `undeclared`. */
export function rehearsalRefusalWireForm(refusal: RehearsalRefusal): RehearsalRefusalWireForm {
    switch (refusal) {
        case RehearsalRefusal.NotAvailable: return 'not-available';
        case RehearsalRefusal.SwitchingNotAllowed: return 'switching-not-allowed';
        case RehearsalRefusal.NotProven: return 'not-proven';
        case RehearsalRefusal.Malformed:
        case RehearsalRefusal.Undeclared: return 'undeclared';
        default: return 'forbidden';
    }
}

/** The refusal of a caller's access, or undefined when it may select the rehearsal. */
export function refusalOf(access: RehearsalAccess): RehearsalRefusal | undefined {
    switch (access) {
        case RehearsalAccess.Selectable: return undefined;
        case RehearsalAccess.NotAvailable: return RehearsalRefusal.NotAvailable;
        default: return RehearsalRefusal.NotPermitted;
    }
}

/** The access a refusal leaves a caller: `not-available` stays, every other refusal is `forbidden`. */
export function accessOf(refusal: RehearsalRefusal | undefined): RehearsalAccess {
    if (refusal === undefined) return RehearsalAccess.Selectable;
    return refusal === RehearsalRefusal.NotAvailable ? RehearsalAccess.NotAvailable : RehearsalAccess.Forbidden;
}
