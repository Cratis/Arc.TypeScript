// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import { beforeEach, describe, it, should } from 'vitest';
import { RehearsalRefusal } from '../../../rehearsals/RehearsalRefusal.js';
import type { AcceptedRehearsal, RehearsalResolution } from '../../../rehearsals/RehearsalResolution.js';
import { RehearsalTrust } from '../../../rehearsals/RehearsalTrust.js';
import { a_staging_rehearsal, headers, reader } from '../given/a_staging_rehearsal.js';

should();
const overrides = 'v1.0123456789abcdef.AQ';

describe('when resolving behind a forwarded identity verifier', () => {
    let proven: RehearsalResolution;
    let provenWithoutPermission: RehearsalResolution;
    let provenUndeclared: RehearsalResolution;
    let unproven: RehearsalResolution;
    let unprovenOverrides: RehearsalResolution;
    beforeEach(async () => {
        // The application lock is closed: under a proof, AuthProxy confirmed the selection with the application.
        const switching = a_staging_rehearsal({}, false, true);
        const sent = headers({ 'x-cratis-rehearsal': 'Staging', 'x-cratis-availability-overrides': overrides });
        proven = await switching.resolve(sent, reader, { rehearsal: 'Staging', overrides, permission: 'narrow' });
        provenWithoutPermission = await switching.resolve(sent, reader, { rehearsal: 'Staging', overrides });
        provenUndeclared = await switching.resolve(headers({ 'x-cratis-rehearsal': 'Preview' }), reader, { rehearsal: 'Preview' });
        unproven = await switching.resolve(sent, reader);
        unprovenOverrides = await switching.resolve(headers({ 'x-cratis-availability-overrides': overrides }), reader);
    });
    it('should run a proven request in the proven rehearsal', () => (proven as AcceptedRehearsal).rehearsal!.name.should.equal('Staging'));
    it('should trust the proof', () => (proven as AcceptedRehearsal).trust.should.equal(RehearsalTrust.Proof));
    it('should use the proven overrides and permission', () => ({ overrides: (proven as AcceptedRehearsal).overrides,
        permission: (proven as AcceptedRehearsal).overridePermission }).should.deep.equal({ overrides, permission: 'narrow' }));
    it('should drop proven overrides without a proven permission', () => ((provenWithoutPermission as AcceptedRehearsal).overrides === undefined).should.be.true);
    it('should refuse a proven rehearsal the application does not declare', () =>
        provenUndeclared.should.deep.equal({ accepted: false, refusal: RehearsalRefusal.Undeclared }));
    it('should refuse a rehearsal no proof covers as not proven', () => unproven.should.deep.equal({ accepted: false, refusal: RehearsalRefusal.NotProven }));
    it('should run a request with unproven overrides in production without them', () =>
        unprovenOverrides.should.deep.equal({ accepted: true, overridePermission: 'none', trust: RehearsalTrust.Default }));
});
