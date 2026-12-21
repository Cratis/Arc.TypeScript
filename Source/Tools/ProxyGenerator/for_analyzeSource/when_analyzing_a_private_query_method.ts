// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import { resolve } from 'node:path';
import { analyzeSource } from '../analyzeSource.js';

const root = resolve(import.meta.dirname, 'given/caller_identity_parity_project');

describe('when an ECMAScript private method declares a query', () => {
    it('should refuse the query in registration and proxy generation', async () => {
        const diagnostic = '@query requires a public static method';
        await import('./given/caller_identity_parity_project/artifacts/private/Mine.js').should.be.rejectedWith(diagnostic);
        (() => analyzeSource(resolve(root, 'tsconfig.json'), resolve(root, 'artifacts/private'))).should.throw(diagnostic);
    });
});
