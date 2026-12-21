// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import { resolve } from 'node:path';
import { analyzeSource } from '../analyzeSource.js';

const root = resolve(import.meta.dirname, 'given/caller_identity_parity_project');

describe('when a caller identity name folds to a reserved request key', () => {
    it('should refuse the declaration in registration and proxy generation', async () => {
        const diagnostic = /page_size.*collides with an argument or a request key the host reads/;
        await import('./given/caller_identity_parity_project/artifacts/reserved/Mine.js').should.be.rejectedWith(diagnostic);
        (() => analyzeSource(resolve(root, 'tsconfig.json'), resolve(root, 'artifacts/reserved'))).should.throw(diagnostic);
    });
});
