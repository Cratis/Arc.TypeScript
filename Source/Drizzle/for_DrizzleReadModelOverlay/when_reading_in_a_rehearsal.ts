// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import { SortDirection } from '@cratis/arc.core';
import type { QueryPage } from '@cratis/arc.core';
import { afterEach, beforeEach, describe, it, should } from 'vitest';
import { eq, like } from 'drizzle-orm';
import { given } from '../given.js';
import { Item, items, Line, lines, sqlite_read_models_with_layers } from './given/sqlite_read_models_with_layers.js';

should();
const titles = (list: { title: string }[]) => list.map(item => item.title).sort();

describe('when reading Drizzle read models in a rehearsal', given(sqlite_read_models_with_layers, context => {
    let found: Item[];
    let removed: Item | null;
    let changed: Item | null;
    let page: QueryPage<Item>;
    let filtered: Item[];
    let composite: Line[];
    let production: Item[];
    let withoutTombstones: Item[];
    beforeEach(async () => {
        await context.establish();
        const models = context.models(Item, items, context.context('Staging'));
        found = await models.find(undefined);
        removed = await models.findById('c');
        changed = await models.findById('b');
        page = await models.queryPage(undefined, { paging: { page: 0, pageSize: 2 }, sorting: { field: 'title', direction: SortDirection.Descending } });
        filtered = await models.find(like(items.title, '%staging%'));
        composite = await context.models(Line, lines, context.context('Staging')).find(eq(lines.order, 'o1'));
        production = await context.models(Item, items, context.context()).find(undefined);
        withoutTombstones = await context.models(Item, items, context.context('Staging'), false).find(undefined);
    });
    afterEach(() => context.close());

    it('should read the rehearsal\'s rows over production\'s, without what the rehearsal removed', () =>
        titles(found).should.deep.equal(['a', 'b in staging', 'd', 'e after the fork']));
    it('should not find a row the rehearsal removed', () => should().equal(removed, null));
    it('should find the rehearsal\'s version of a row', () => changed!.title.should.equal('b in staging'));
    it('should count and page what the rehearsal sees', () =>
        [page.totalItems, page.items.map(item => item.title)].should.deep.equal([4, ['e after the fork', 'd']]));
    it('should filter what the rehearsal sees', () => titles(filtered).should.deep.equal(['b in staging']));
    it('should hide a removed row with a composite key by its encoding', () => titles(composite).should.deep.equal(['o1/1']));
    it('should read production outside the rehearsal', () => titles(production).should.deep.equal(['a', 'b', 'c', 'e after the fork']));
    it('should read the rehearsal\'s event store database for its removals', () => context.opened.should.include('acme~staging'));
    it('should leave removed rows visible without the event store databases', () =>
        titles(withoutTombstones).should.deep.equal(['a', 'b in staging', 'c', 'd', 'e after the fork']));
}));
