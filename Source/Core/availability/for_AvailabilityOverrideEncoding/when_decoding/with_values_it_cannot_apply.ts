// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import { beforeEach, describe, it, should } from 'vitest';
import { decodeAvailabilityOverrides, OverrideDecodeFailure } from '../../AvailabilityOverrideEncoding.js';
import type { AvailabilityOverrideManifest } from '../../AvailabilityOverrideManifest.js';
import { the_published_manifest } from '../given/the_published_manifest.js';

should();
const cases: readonly [string, string, OverrideDecodeFailure][] = [
    ['another manifest version', 'v1.0123456789abcdef.gQ', OverrideDecodeFailure.ManifestVersionMismatch],
    ['another encoding version', 'v2.69cd5d8b63aa83f5.gQ', OverrideDecodeFailure.UnsupportedEncoding],
    ['the reserved switch value', 'v1.69cd5d8b63aa83f5.Aw', OverrideDecodeFailure.UnassignedSwitchValue],
    ['more bytes than the entries need', 'v1.69cd5d8b63aa83f5.gQE', OverrideDecodeFailure.Malformed],
    ['a non-canonical spelling', 'v1.69cd5d8b63aa83f5.gR', OverrideDecodeFailure.Malformed],
    ['padding', 'v1.69cd5d8b63aa83f5.gQ==', OverrideDecodeFailure.Malformed],
    ['an uppercase manifest version', 'v1.69CD5D8B63AA83F5.gQ', OverrideDecodeFailure.Malformed],
    ['too many parts', 'v1.69cd5d8b63aa83f5.gQ.gQ', OverrideDecodeFailure.Malformed]
];

for (const [name, value, failure] of cases) {
    describe(`when decoding overrides with ${name}`, () => {
        let manifest: AvailabilityOverrideManifest;
        beforeEach(async () => { manifest = await the_published_manifest(); });
        it(`should refuse them as ${failure}`, () => decodeAvailabilityOverrides(value, manifest).should.deep.equal({ failure }));
    });
}
