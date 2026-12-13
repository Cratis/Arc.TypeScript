// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import type { ForwardedIdentityNonceStore } from '../ForwardedIdentityNonceStore.js';
import { canonicalizeForwardedIdentityV2 } from '../forwardedIdentityV2Canonicalization.js';
import { verifyForwardedIdentityV2 } from '../ForwardedIdentityV2Verifier.js';
import { ProcessLocalForwardedIdentityNonceStore } from '../ProcessLocalForwardedIdentityNonceStore.js';
import { fixture, requestOf, settingsFor } from './given/the_shared_vectors.js';

describe('when verifying the shared vectors', () => {
    let mismatches: string[];
    let matched: number;
    let canonicalMatches: number;
    beforeEach(async () => {
        mismatches = [];
        matched = 0;
        canonicalMatches = 0;
        // A replay group shares one store, in file order; every other case starts with fresh replay state.
        const groups = new Map<string, ForwardedIdentityNonceStore>();
        for (const vector of fixture.cases) {
            let store: ForwardedIdentityNonceStore = new ProcessLocalForwardedIdentityNonceStore();
            if (vector.replayGroup) {
                if (!groups.has(vector.replayGroup)) groups.set(vector.replayGroup, store);
                store = groups.get(vector.replayGroup)!;
            }
            const settings = settingsFor(vector, store);
            const result = await verifyForwardedIdentityV2(settings, requestOf(vector));
            const callerSource = result.accepted && result.bearer ? `${result.bearer.kind}-verifier` : undefined;
            const actual = { result: result.accepted ? 'accept' : 'reject', reason: result.accepted ? 'ok' : result.reason, callerSource };
            const expected = vector.expected;
            if (actual.result !== expected.result || actual.reason !== expected.reason || actual.callerSource !== expected.callerSource)
                mismatches.push(`${vector.name}: expected ${expected.result}/${expected.reason}/${expected.callerSource}; got ${actual.result}/${actual.reason}/${actual.callerSource}`);
            else matched++;
            if (expected.result === 'accept') {
                const bytes = canonicalizeForwardedIdentityV2(settings.audience, requestOf(vector), vector.envelope.split('.'), settings.tenantHeader).bytes;
                if (bytes.equals(Buffer.from(vector.signingInput, 'utf8'))) canonicalMatches++;
                else mismatches.push(`${vector.name}: canonical bytes differ`);
            }
        }
    });
    it('should match every outcome', () => mismatches.should.deep.equal([]));
    it('should exercise the whole fixture', () => matched.should.equal(220));
    it('should check the canonical bytes of every accepted case', () =>
        canonicalMatches.should.equal(fixture.cases.filter(vector => vector.expected.result === 'accept').length));
});
