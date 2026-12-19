// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import { beforeEach, describe, it, should } from 'vitest';
import { routeFor } from '../createRouteTable.js';

should();
describe('when resolving an explicit path that changes between reads', () => {
    let route: string;
    beforeEach(() => {
        let reads = 0;
        const operation = { name: 'Save', get path() { return ++reads <= 3 ? '/jobs' : '/other'; } };
        route = routeFor(operation, 'api', 0, true);
    });
    it('should read the path at each validation and the final normalization', () => route.should.equal('/other'));
});
