// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import { beforeEach, describe, it, should } from 'vitest';
import { ServiceRegistry } from '../../ServiceRegistry.js';

should();
describe('when disposing a registry whose subclass overrides the shutdown participant guard', () => {
    let failure: unknown;
    beforeEach(async () => {
        class Overriding extends ServiceRegistry {
            override get inShutdownParticipant(): boolean { return true; }
        }
        try { await new Overriding().dispose(); } catch (error) { failure = error; }
    });
    it('should decide from the private participant state', () => (failure === undefined).should.be.true);
});
