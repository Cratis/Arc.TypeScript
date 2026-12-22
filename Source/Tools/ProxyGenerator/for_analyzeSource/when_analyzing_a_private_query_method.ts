// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import { resolve } from 'node:path';
import { analyzeSource } from '../analyzeSource.js';
import { failureMessage } from './given/a_failure_message.js';

const root = resolve(import.meta.dirname, 'given/caller_identity_parity_project');
const diagnostic = '@query requires a public static method';

describe('when an ECMAScript private method declares a query', () => {
    describe('in registration', () => {
        let failure: string;
        beforeEach(async () => {
            failure = await failureMessage(() => import('./given/caller_identity_parity_project/artifacts/private/Mine.js'));
        });

        it('should report an invalid query method', () => {
            failure.should.contain(diagnostic);
        });
    });

    describe('in proxy generation', () => {
        let failure: string;
        beforeEach(async () => {
            failure = await failureMessage(() => analyzeSource(resolve(root, 'tsconfig.json'), resolve(root, 'artifacts/private')));
        });

        it('should report an invalid query method', () => {
            failure.should.contain(diagnostic);
        });
    });
});
