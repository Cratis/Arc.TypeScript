// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import { afterEach, beforeEach, describe, it, should } from 'vitest';
import type { ArcServer } from '../../ArcServer.js';
import { AvailabilitySwitch, encodeAvailabilityOverrides } from '../../availability/AvailabilityOverrideEncoding.js';
import { aRehearsingServer, caller, dock, pay, send } from '../given/a_rehearsing_server.js';

should();
describe('when running with overrides the caller may only narrow with', () => {
    let server: ArcServer;
    let widened: Response;
    let narrowed: Response;
    beforeEach(async () => {
        ({ server } = aRehearsingServer('Production', { overridePermission: 'narrow', overrideRoles: 'Tester' }));
        const manifest = (await server.overrideManifest())!;
        const headers = { ...caller('tess', 'Tester'), 'x-cratis-availability-override-permission': 'widen',
            'x-cratis-availability-overrides': encodeAvailabilityOverrides(manifest, { 'audience:Plus': AvailabilitySwitch.On, 'part:Fleet/Billing': AvailabilitySwitch.Off }) };
        widened = (await send(server, dock, headers))!;
        narrowed = (await send(server, pay, headers))!;
    });
    afterEach(() => server.dispose());

    it('should not switch anything on', () => widened.status.should.equal(403));
    it('should switch parts off', () => narrowed.status.should.equal(403));
});
