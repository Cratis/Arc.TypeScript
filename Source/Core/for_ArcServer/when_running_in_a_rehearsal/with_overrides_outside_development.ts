// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import { afterEach, beforeEach, describe, it, should } from 'vitest';
import type { ArcServer } from '../../ArcServer.js';
import { AvailabilitySwitch, encodeAvailabilityOverrides } from '../../availability/AvailabilityOverrideEncoding.js';
import { aRehearsingServer, caller, dock, pay, send } from '../given/a_rehearsing_server.js';

should();
describe('when sending availability overrides outside Development', () => {
    let server: ArcServer;
    let narrowed: Response;
    let notAllowedToOverride: Response;
    let inProduction: Response;
    beforeEach(async () => {
        ({ server } = aRehearsingServer('Production', { allowRehearsalSwitching: true }));
        const manifest = (await server.overrideManifest())!;
        const overrides = (switches: Record<string, AvailabilitySwitch>) =>
            ({ 'x-cratis-availability-overrides': encodeAvailabilityOverrides(manifest, switches) });
        const plusOff = overrides({ 'audience:Plus': AvailabilitySwitch.Off });
        narrowed = (await send(server, dock, { ...caller('tess', 'Tester'), 'x-cratis-rehearsal': 'Staging', ...plusOff }))!;
        notAllowedToOverride = (await send(server, dock, { ...caller('dave', 'Developer'), 'x-cratis-rehearsal': 'Staging', ...plusOff }))!;
        inProduction = (await send(server, pay, { ...caller('tess', 'Tester'), ...overrides({ 'part:Fleet/Billing': AvailabilitySwitch.Off }) }))!;
    });
    afterEach(() => server.dispose());

    it('should narrow availability inside a rehearsal that lets the caller', () => narrowed.status.should.equal(403));
    it('should drop the overrides of a caller the rehearsal does not let override', () => notAllowedToOverride.status.should.equal(200));
    it('should always run production as declared', () => inProduction.status.should.equal(200));
});
