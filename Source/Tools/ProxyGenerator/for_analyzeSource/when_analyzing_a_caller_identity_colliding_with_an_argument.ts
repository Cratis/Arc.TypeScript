// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import { resolve } from 'node:path';
import { ArcApplicationBuilder } from '@cratis/arc.core';
import { analyzeSource } from '../analyzeSource.js';
import { failureMessage } from './given/a_failure_message.js';
import { Mine } from './given/caller_identity_parity_project/artifacts/colliding_argument/Mine.js';

const root = resolve(import.meta.dirname, 'given/caller_identity_parity_project');

describe('when a caller identity name folds to another argument key', () => {
    describe('in registration', () => {
        let failure: string;
        beforeEach(async () => {
            failure = await failureMessage(() => new ArcApplicationBuilder().add(Mine).build());
        });

        it('should refuse the caller identity binding', () => {
            failure.should.contain('Invalid caller identity parameter Mine.current.ownerKey');
        });
    });

    describe('in proxy generation', () => {
        let failure: string;
        beforeEach(async () => {
            failure = await failureMessage(() => analyzeSource(resolve(root, 'tsconfig.json'), resolve(root, 'artifacts/colliding_argument')));
        });

        it('should report a caller identity name collision', () => {
            failure.should.contain('caller identity ownerKey collides with an argument');
        });
    });
});
