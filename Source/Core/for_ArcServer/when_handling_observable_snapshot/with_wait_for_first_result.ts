// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import { should } from 'vitest';
import { z } from 'zod';
import { ArcServer } from '../../ArcServer.js';
import type { QueryResult } from '../../queries/QueryResult.js';
import { CurrentValueSubject } from '../../queries/observable/CurrentValueSubject.js';
import { defineObservableQuery } from '../../queries/observable/defineObservableQuery.js';
import { trackedSource } from '../../queries/observable/for_ObservableQuerySession/given/a_tracked_source.js';

should();

describe('when handling an observable snapshot with wait for first result', () => {
    let timeoutStatus: number | undefined;
    let timeoutResult: QueryResult<number>;
    let resultStatus: number | undefined;
    let result: QueryResult<number>;

    beforeEach(async () => {
        const subject = new CurrentValueSubject<number>();
        const tracked = trackedSource(subject);
        const server = new ArcServer({ observableQueries: [defineObservableQuery({
            name: 'Number', schema: z.object({}), observe: () => tracked
        })], development: true });
        const timeout = await server.handle(new Request('http://localhost/api/number?waitForFirstResult=true&waitForFirstResultTimeout=0.01'));
        timeoutStatus = timeout?.status;
        timeoutResult = await timeout!.json();
        const pending = server.handle(new Request('http://localhost/api/number?waitForFirstResult=true'));
        await tracked.opened();
        subject.next(42);
        const response = await pending;
        resultStatus = response?.status;
        result = await response!.json();
        await server.dispose();
    });

    it('should time out when no value arrives', () => { timeoutStatus?.should.equal(408); });
    it('should mark a timed-out wait as a failure', () => { timeoutResult.hasExceptions.should.equal(true); });
    it('should omit the hint on a timed-out wait', () => { timeoutResult.should.not.have.property('notReadyHint'); });
    it('should succeed after a value arrives', () => { resultStatus?.should.equal(200); });
    it('should return the first value', () => { result.data!.should.equal(42); });
    it('should omit the hint after a value arrives', () => { result.should.not.have.property('notReadyHint'); });
});
