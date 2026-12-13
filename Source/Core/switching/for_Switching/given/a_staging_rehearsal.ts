// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import type { Principal } from '../../../identity/Principal.js';
import { Rehearsals } from '../../../rehearsals/Rehearsals.js';
import { Switching } from '../../Switching.js';
import type { SwitchingOptions } from '../../SwitchingOptions.js';

export const tester: Principal = { id: 'tess', roles: ['Tester'], isAuthenticated: true };
export const reader: Principal = { id: 'reid', roles: ['Reader'], isAuthenticated: true };

/** Switching for an application declaring the Staging rehearsal. */
export const a_staging_rehearsal = (options: SwitchingOptions = {}, development = false, forwardedIdentity = false): Switching =>
    new Switching(new Rehearsals([{ name: 'Staging', grants: ['Preview'], suspends: ['Payments/Settlement'] }]), options, development, forwardedIdentity);

export const headers = (values: Record<string, string>): Headers => new Headers(values);
