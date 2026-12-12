// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import type { AvailabilityOverridePermission } from '../switching/AvailabilityOverridePermission.js';
import type { RehearsalDefinition } from './RehearsalDefinition.js';
import type { RehearsalRefusal } from './RehearsalRefusal.js';
import type { RehearsalTrust } from './RehearsalTrust.js';

/** A request may run in the rehearsal, with the encoded overrides the permission lets it apply. */
export interface AcceptedRehearsal {
    readonly accepted: true;
    readonly rehearsal?: RehearsalDefinition;
    /** The encoded overrides; undefined when none were sent or the permission is `none`. */
    readonly overrides?: string;
    readonly overridePermission: AvailabilityOverridePermission;
    readonly trust: RehearsalTrust;
}

/** A request asked for a rehearsal it may not run in. */
export interface RefusedRehearsal {
    readonly accepted: false;
    readonly refusal: RehearsalRefusal;
}

/** What the trust rules decided for a request. */
export type RehearsalResolution = AcceptedRehearsal | RefusedRehearsal;
