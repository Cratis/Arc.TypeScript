// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import { describe, should } from 'vitest';
import { z } from 'zod';
import { ArcServer } from '../../ArcServer.js';
import { CurrentValueSubject } from '../../queries/observable/CurrentValueSubject.js';
import { defineObservableQuery } from '../../queries/observable/defineObservableQuery.js';

should();

describe.each([
    { method: 'GET', search: '?waitForFirstResultTimeout=5' },
    { method: 'QUERY', search: '', body: '{}' }
])('when handling a $method observable snapshot with a pending value', ({ method, search, body }) => {
    let status: number | undefined;
    let result: { isReady: boolean; hasExceptions: boolean; notReadyHint: string };

    beforeEach(async () => {
        const server = new ArcServer({ observableQueries: [defineObservableQuery({
            name: 'Numbers', schema: z.object({}), observe: () => new CurrentValueSubject<number[]>()
        })] });
        const response = await server.handle(new Request(`http://localhost/api/numbers${search}`, { method, body }));
        status = response?.status;
        result = await response!.json();
        await server.dispose();
    });

    it('should report pending', () => { status?.should.equal(202); });
    it('should report the value is not ready', () => { result.isReady.should.equal(false); });
    it('should not report an exception', () => { result.hasExceptions.should.equal(false); });
    it('should tell callers how to wait', () => { result.notReadyHint.should.contain('waitForFirstResult=true'); });
    it('should give the timeout override and default', () => {
        result.notReadyHint.should.match(/waitForFirstResultTimeout=<seconds>.*30-second default/);
    });
});
