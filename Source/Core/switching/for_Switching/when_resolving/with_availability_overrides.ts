// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import { beforeEach, describe, it, should } from 'vitest';
import type { RehearsalResolution } from '../../../rehearsals/RehearsalResolution.js';
import { RehearsalTrust } from '../../../rehearsals/RehearsalTrust.js';
import { a_staging_rehearsal, headers, tester } from '../given/a_staging_rehearsal.js';

should();
const overrides = { 'x-cratis-availability-overrides': 'v1.69cd5d8b63aa83f5.gQ', 'x-cratis-availability-override-permission': 'widen' };

describe('when resolving overrides inside a rehearsal that lets the caller override', () => {
    let resolution: RehearsalResolution;
    beforeEach(async () => {
        resolution = await a_staging_rehearsal({ allowRehearsalSwitching: true }).resolve(headers({ ...overrides, 'x-cratis-rehearsal': 'Staging' }), tester);
    });
    it('should keep them with the rehearsal\'s permission, never the forwarded one', () => resolution.should.deep.include({
        accepted: true, overrides: 'v1.69cd5d8b63aa83f5.gQ', overridePermission: 'narrow', trust: RehearsalTrust.Policy }));
});

describe('when resolving overrides in production outside Development', () => {
    let resolution: RehearsalResolution;
    beforeEach(async () => {
        resolution = await a_staging_rehearsal({ allowRehearsalSwitching: true }).resolve(headers(overrides), tester);
    });
    it('should drop them: production always runs as declared', () =>
        resolution.should.deep.equal({ accepted: true, overridePermission: 'none', trust: RehearsalTrust.Default }));
});
