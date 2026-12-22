// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import { resolve } from 'node:path';
import { analyzeSource } from '../analyzeSource.js';
import { ArcApplicationBuilder } from '@cratis/arc.core';
import { Mine } from './given/caller_identity_parity_project/artifacts/folded/Mine.js';
import { renderSource } from '../renderSource.js';

const root = resolve(import.meta.dirname, 'given/caller_identity_parity_project');

describe('when analyzing a hidden caller identity slot with a folded name', () => {
    let proxy: string;
    beforeEach(async () => {
        await new ArcApplicationBuilder().add(Mine).build();
        const analysis = analyzeSource(resolve(root, 'tsconfig.json'), resolve(root, 'artifacts/folded'));
        proxy = [...renderSource(analysis).values()].join('\n');
    });

    it('should generate the query proxy without the caller identity', () => {
        proxy.should.contain('filter').and.not.match(/owner_?key/iu);
    });
});
