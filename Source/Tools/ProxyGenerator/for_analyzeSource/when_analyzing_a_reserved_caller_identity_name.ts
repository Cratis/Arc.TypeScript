// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import { resolve } from 'node:path';
import { analyzeSource } from '../analyzeSource.js';
import { failureMessage } from './given/a_failure_message.js';

const root = resolve(import.meta.dirname, 'given/caller_identity_parity_project');
const diagnostic = /page_size.*collides with an argument or a request key the host reads/;

describe('when a caller identity name folds to a reserved request key', () => {
    describe('in registration', () => {
        let failure: string;
        beforeEach(async () => {
            failure = await failureMessage(() => import('./given/caller_identity_parity_project/artifacts/reserved/Mine.js'));
        });

        it('should report a caller identity name collision', () => {
            failure.should.match(diagnostic);
        });
    });

    describe('in proxy generation', () => {
        let failure: string;
        beforeEach(async () => {
            failure = await failureMessage(() => analyzeSource(resolve(root, 'tsconfig.json'), resolve(root, 'artifacts/reserved')));
        });

        it('should report a caller identity name collision', () => {
            failure.should.match(diagnostic);
        });
    });
});
