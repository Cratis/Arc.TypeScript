// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import { queryStages } from '../overlays/MongoReadModelOverlay.js';

const sortOf = (sort: unknown) => [...(queryStages({}, { sort }).find(stage => '$sort' in stage)?.$sort as Map<string, number> ?? [])];

describe('when applying a query sort in a rehearsal or branch', () => {
    const ordered: [string, unknown][] = [
        ['an object', { title: 1, year: -1 }],
        ['a list of pairs', [['title', 1], ['year', -1]]],
        ['a Map', new Map<string, unknown>([['title', 'asc'], ['year', 'desc']])],
        ['named directions', [['title', 'ascending'], ['year', 'DESCENDING']]]
    ];
    for (const [kind, sort] of ordered) {
        it(`should sort by the fields of ${kind} in their order`, () => sortOf(sort).should.deep.equal([['title', 1], ['year', -1]]));
    }
    it('should keep the order of numeric field names', () =>
        sortOf(new Map([['title', 1], ['2', -1]])).should.deep.equal([['title', 1], ['2', -1]]));
    it('should sort ascending by a field name', () => sortOf('title').should.deep.equal([['title', 1]]));
    it('should sort ascending by a list of field names', () => sortOf(['title', 'year']).should.deep.equal([['title', 1], ['year', 1]]));
    it('should sort by a single pair', () => sortOf(['year', -1]).should.deep.equal([['year', -1]]));
    for (const [kind, sort] of [['an empty object', {}], ['an empty list', []], ['an empty Map', new Map()]] as [string, unknown][]) {
        it(`should not sort for ${kind}`, () => sortOf(sort).should.deep.equal([]));
    }
    for (const [kind, sort] of [['an object', { score: { $meta: 'textScore' } }], ['a pair', ['score', { $meta: 'textScore' }]]] as [string, unknown][]) {
        it(`should refuse a text score sort given as ${kind}`, () => (() => queryStages({}, { sort })).should.throw(TypeError, '$meta'));
    }
    it('should refuse a natural order sort', () => (() => queryStages({}, { sort: { $natural: 1 } })).should.throw(TypeError, '$natural'));
    it('should refuse an unknown direction', () => (() => queryStages({}, { sort: [['title', 2]] })).should.throw(TypeError, 'direction'));
});
