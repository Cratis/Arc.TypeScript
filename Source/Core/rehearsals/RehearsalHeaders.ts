// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.

/** The request headers that select a rehearsal and carry availability overrides. */
export const RehearsalHeaders = {
    /** Selects the rehearsal a request runs in. Absent means production. */
    rehearsal: 'x-cratis-rehearsal',
    /** The rehearsal a client expects to run in: a rehearsal name, or `production`. It never selects one; a mismatch is refused with 409. */
    expectedRehearsal: 'x-cratis-expected-rehearsal',
    /** Names an application branch. Never selectable from outside: Arc never reads it from a caller. */
    branch: 'x-cratis-branch',
    /** The caller's availability overrides, encoded as `v1.<manifestVersion>.<bits>`. */
    availabilityOverrides: 'x-cratis-availability-overrides',
    /** The override permission AuthProxy confirmed. Only a forwarded identity proof makes it trusted, so this host never reads it. */
    availabilityOverridePermission: 'x-cratis-availability-override-permission'
} as const;
