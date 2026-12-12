// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import { beforeEach, describe, it, should } from 'vitest';
import type { RehearsalResolution } from '../../../rehearsals/RehearsalResolution.js';
import { RehearsalTrust } from '../../../rehearsals/RehearsalTrust.js';
import { a_staging_rehearsal, headers, tester } from '../given/a_staging_rehearsal.js';

should();
describe('when resolving a rehearsal the switching policy allows', () => {
    let resolution: RehearsalResolution;
    beforeEach(async () => {
        resolution = await a_staging_rehearsal({ allowRehearsalSwitching: true, rehearsalRoles: 'Tester' })
            .resolve(headers({ 'x-cratis-rehearsal': 'staging' }), tester);
    });
    it('should accept the declared rehearsal through the policy', () => resolution.should.deep.include({ accepted: true, trust: RehearsalTrust.Policy }));
    it('should resolve the declared name', () => (resolution.accepted && resolution.rehearsal?.name)!.should.equal('Staging'));
});

describe('when resolving a rehearsal on a Development host', () => {
    let resolution: RehearsalResolution;
    beforeEach(async () => {
        resolution = await a_staging_rehearsal({}, true).resolve(headers({ 'x-cratis-rehearsal': 'Staging', 'x-cratis-availability-overrides': 'v1.x.y' }), undefined);
    });
    it('should accept it without the application lock or the policy', () =>
        resolution.should.deep.include({ accepted: true, trust: RehearsalTrust.Development, overridePermission: 'widen', overrides: 'v1.x.y' }));
});

describe('when resolving a request that names only a branch', () => {
    let resolution: RehearsalResolution;
    beforeEach(async () => {
        resolution = await a_staging_rehearsal({ allowRehearsalSwitching: true }).resolve(headers({ 'x-cratis-branch': 'Staging' }), tester);
    });
    it('should never read the branch and run in production', () =>
        resolution.should.deep.equal({ accepted: true, rehearsal: undefined, overrides: undefined, overridePermission: 'none', trust: RehearsalTrust.Default }));
});
