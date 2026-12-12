// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import { beforeEach, describe, it, should } from 'vitest';
import { decodeAvailabilityOverrides } from '../../AvailabilityOverrideEncoding.js';
import { the_published_manifest, the_published_overrides } from '../given/the_published_manifest.js';

should();
describe('when decoding the published vector', () => {
    let decoded: ReturnType<typeof decodeAvailabilityOverrides>;
    beforeEach(async () => { decoded = decodeAvailabilityOverrides(the_published_overrides, await the_published_manifest()); });
    it('should switch Plus on and Fleet/Billing off', () => decoded.should.deep.equal({
        overrides: { enabledAudiences: ['Plus'], disabledAudiences: [], enabledPaths: [], disabledPaths: ['Fleet/Billing'] }
    }));
});
