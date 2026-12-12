// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import { describe, it, should } from 'vitest';
import { InvalidRehearsal } from '../InvalidRehearsal.js';
import { Rehearsals } from '../Rehearsals.js';

should();
describe('when declaring rehearsals', () => {
    it('should find a declared rehearsal without regard to case', () =>
        new Rehearsals([{ name: 'Staging', grants: ['Preview'] }]).get('STAGING')!.name.should.equal('Staging'));
    it('should refuse a name that does not start with a letter', () => (() => new Rehearsals([{ name: '1st' }])).should.throw(InvalidRehearsal));
    it('should refuse a name longer than 32 characters', () => (() => new Rehearsals([{ name: `A${'b'.repeat(32)}` }])).should.throw(InvalidRehearsal));
    it('should refuse the reserved name Production in any case', () => (() => new Rehearsals([{ name: 'production' }])).should.throw(InvalidRehearsal));
    it('should refuse the reserved name Main', () => (() => new Rehearsals([{ name: 'Main' }])).should.throw(InvalidRehearsal));
    it('should refuse a name declared twice in another case', () =>
        (() => new Rehearsals([{ name: 'Staging' }, { name: 'staging' }])).should.throw(InvalidRehearsal));
});
