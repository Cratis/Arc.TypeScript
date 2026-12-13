// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import { availableFor } from '../../../availability/AvailabilityExpression.js';
import type { Principal } from '../../../identity/Principal.js';
import { Rehearsals } from '../../../rehearsals/Rehearsals.js';
import type { RehearsalGateEvaluator } from '../../rehearsalGatesPolicy.js';
import { Switching } from '../../Switching.js';
import { switchingCaller, type SwitchingCaller } from '../../SwitchingCaller.js';
import type { SwitchingOptions } from '../../SwitchingOptions.js';

export const tester: SwitchingCaller = switchingCaller({ id: 'tess', roles: ['Tester'], isAuthenticated: true });
export const reader: SwitchingCaller = switchingCaller({ id: 'reid', roles: ['Reader'], isAuthenticated: true });
export const anonymous: SwitchingCaller = switchingCaller(undefined);

/** Staging is available to tess only, and authorizes the Tester role; so do its narrow overrides. */
const gates: RehearsalGateEvaluator = {
    isAvailableTo: caller => Promise.resolve(caller.principal?.id === 'tess'),
    isAuthorizedBy: caller => Promise.resolve((caller.principal as Principal | undefined)?.roles.includes('Tester') === true)
};

/** Switching for an application declaring the gated Staging rehearsal. */
export const a_staging_rehearsal = (options: SwitchingOptions = {}, development = false, forwardedIdentity = false): Switching =>
    new Switching(new Rehearsals([{ name: 'Staging', grants: ['Preview'], suspends: ['Payments/Settlement'],
        availableFor: availableFor('Rehearsers'), authorize: 'RehearsalUsers', overrides: { permission: 'narrow', authorize: 'RehearsalUsers' } }]),
    options, development, forwardedIdentity, gates);

export const headers = (values: Record<string, string>): Headers => new Headers(values);
