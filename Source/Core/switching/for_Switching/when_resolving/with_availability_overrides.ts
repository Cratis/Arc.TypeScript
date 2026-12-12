// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import { beforeEach, describe, it, should } from 'vitest';
import type { RehearsalResolution } from '../../../rehearsals/RehearsalResolution.js';
import { RehearsalTrust } from '../../../rehearsals/RehearsalTrust.js';
import { a_staging_rehearsal, headers, reader, tester } from '../given/a_staging_rehearsal.js';

should();
const overrides = { 'x-cratis-availability-overrides': 'v1.69cd5d8b63aa83f5.gQ', 'x-cratis-availability-override-permission': 'widen' };

describe('when resolving overrides from a caller in the override roles', () => {
    let resolution: RehearsalResolution;
    beforeEach(async () => {
        resolution = await a_staging_rehearsal({ overridePermission: 'narrow', overrideRoles: 'Tester' }).resolve(headers(overrides), tester);
    });
    it('should keep them with the configured permission, never the forwarded one', () => resolution.should.deep.include({
        accepted: true, overrides: 'v1.69cd5d8b63aa83f5.gQ', overridePermission: 'narrow', trust: RehearsalTrust.Policy }));
});

describe('when resolving overrides from a caller outside the override roles', () => {
    let resolution: RehearsalResolution;
    beforeEach(async () => {
        resolution = await a_staging_rehearsal({ overridePermission: 'widen', overrideRoles: 'Tester' }).resolve(headers(overrides), reader);
    });
    it('should drop them and run in production', () =>
        resolution.should.deep.include({ accepted: true, overrides: undefined, overridePermission: 'none', trust: RehearsalTrust.Default }));
});
