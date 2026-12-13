// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import { enterReadModelOverlay, ReadModelOverlay } from '@cratis/arc.core';
import { afterEach, beforeEach, describe, it, should } from 'vitest';
import { given } from '../given.js';
import { Item, items, sqlite_read_models_with_layers } from './given/sqlite_read_models_with_layers.js';

should();
const titles = (list: { title: string }[]) => list.map(item => item.title).sort();

describe('when reading Drizzle read models in a branch', given(sqlite_read_models_with_layers, context => {
    let ofProduction: Item[];
    let ofRehearsal: Item[];
    beforeEach(async () => {
        await context.establish();
        const models = context.models(Item, items, context.context());
        ofProduction = await enterReadModelOverlay(ReadModelOverlay.forBranch('abcdefghij', undefined, 10n), () => models.find(undefined));
        ofRehearsal = await enterReadModelOverlay(ReadModelOverlay.forBranch('abcdefghij', 'Staging', 10n), () => models.find(undefined));
    });
    afterEach(() => context.close());

    it('should read a branch of production over production at the fork point, without what the branch removed', () =>
        titles(ofProduction).should.deep.equal(['b', 'c in the branch']));
    it('should read a branch of a rehearsal over the rehearsal as it is now', () =>
        titles(ofRehearsal).should.deep.equal(['a', 'b in staging', 'd', 'e after the fork']));
    it('should read each layer\'s removals from the event store database of its namespace', () =>
        [...new Set(context.opened)].should.deep.equal(['acme', 'acme~staging']));
}));
