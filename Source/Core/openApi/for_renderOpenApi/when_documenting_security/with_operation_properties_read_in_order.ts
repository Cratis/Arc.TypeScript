// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import { beforeEach, describe, it, should } from 'vitest';
import type { Operation } from '../../../http/Operation.js';
import { renderOpenApi } from '../../renderOpenApi.js';
import { an_operation_set } from '../given/an_operation_set.js';

should();
describe('when documenting operations', () => {
    let reads: string[];
    beforeEach(() => {
        const operations = new an_operation_set();
        reads = [];
        const spy = (operation: Operation): Operation => new Proxy(operation, {
            get(target, property, receiver) { reads.push(`${operation.kind}.${String(property)}`); return Reflect.get(target, property, receiver) as unknown; }
        });
        renderOpenApi([spy(operations.command)], [spy(operations.query)], { authentication: [] });
    });
    it('should read the operation properties in a stable order', () => reads.should.deep.equal(EXPECTED));
});
const EXPECTED = [
    'command.kind',
    'command.authorization',
    'command.generatedReturn',
    'command.kind',
    'command.kind',
    'command.inputSchema',
    'command.generatedReturn',
    'command.kind',
    'command.fullyQualifiedName',
    'command.route',
    'command.routeNamespace',
    'command.namespace',
    'command.inputSchema',
    'command.route',
    'command.summary',
    'command.kind',
    'command.generatedReturn',
    'command.kind',
    'command.generatedReturn',
    'command.kind',
    'command.generatedReturn',
    'command.kind',
    'command.kind',
    'command.route',
    'command.name',
    'command.generatedReturn',
    'command.kind',
    'command.generatedReturn',
    'command.kind',
    'command.generatedReturn',
    'command.kind',
    'command.generatedReturn',
    'command.kind',
    'query.kind',
    'query.authorization',
    'query.generatedReturn',
    'query.kind',
    'query.kind',
    'query.inputSchema',
    'query.generatedReturn',
    'query.kind',
    'query.inputSchema',
    'query.fullyQualifiedName',
    'query.route',
    'query.routeNamespace',
    'query.namespace',
    'query.inputSchema',
    'query.route',
    'query.summary',
    'query.kind',
    'query.generatedReturn',
    'query.kind',
    'query.generatedReturn',
    'query.kind',
    'query.generatedReturn',
    'query.kind',
    'query.kind'
];
