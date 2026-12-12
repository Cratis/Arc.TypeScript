// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import { beforeEach, describe, it, should } from 'vitest';
import { AvailabilitySwitch, encodeAvailabilityOverrides } from '../AvailabilityOverrideEncoding.js';
import type { AvailabilityOverrideManifest } from '../AvailabilityOverrideManifest.js';
import { the_published_manifest, the_published_overrides } from './given/the_published_manifest.js';

should();
describe('when encoding the published vector', () => {
    let manifest: AvailabilityOverrideManifest;
    let encoded: string;
    beforeEach(async () => {
        manifest = await the_published_manifest();
        encoded = encodeAvailabilityOverrides(manifest, { 'audience:Plus': AvailabilitySwitch.On, 'part:Fleet/Billing': AvailabilitySwitch.Off });
    });
    it('should order the entries ordinally, audiences before parts', () =>
        manifest.entries.should.deep.equal(['audience:Plus', 'audience:Preview', 'part:Fleet', 'part:Fleet/Billing']));
    it('should version the entries with the published manifest version', () => manifest.version.should.equal('69cd5d8b63aa83f5'));
    it('should encode the published value', () => encoded.should.equal(the_published_overrides));
});
