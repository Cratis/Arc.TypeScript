// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import { describe, it } from 'vitest';
import { ReadModelOverlay } from '../ReadModelOverlay.js';

describe('when getting the overlay of a branch', () => {
    describe('of production', () => {
        const overlay = ReadModelOverlay.forBranch('abcdefghij', undefined, 42n);
        const layer = overlay.layers[0]!;

        it('should read the branch on top of production', () => overlay.suffixes.should.deep.equal(['abcdefghij']));
        it('should read production at the fork point', () => overlay.forkPoint!.should.equal(42n));
        it('should name the branch\'s read models with its suffix', () => overlay.apply('accounts', 0).should.equal('accounts~abcdefghij'));
        it('should keep its removals in production\'s event store database', () => layer.eventStoreNamespace('acme').should.equal('acme'));
        it('should keep its removals in a suffixed collection', () => layer.eventStoreName('branch-tombstones').should.equal('branch-tombstones~abcdefghij'));
    });

    describe('of a rehearsal', () => {
        const overlay = ReadModelOverlay.forBranch('abcdefghij', 'Staging', 42n);
        const [branch, rehearsal] = overlay.layers;

        it('should read the branch, then the rehearsal, then production', () => overlay.suffixes.should.deep.equal(['staging~abcdefghij', 'staging']));
        it('should read the rehearsal live', () => (overlay.forkPoint === undefined).should.be.true);
        it('should keep the branch\'s removals in the rehearsal\'s event store database', () => branch!.eventStoreNamespace('acme').should.equal('acme~staging'));
        it('should keep the branch\'s removals in a suffixed collection', () => branch!.eventStoreName('branch-tombstones').should.equal('branch-tombstones~abcdefghij'));
        it('should keep the rehearsal\'s removals unsuffixed in its own database', () => rehearsal!.eventStoreName('branch-tombstones').should.equal('branch-tombstones'));
    });
});
