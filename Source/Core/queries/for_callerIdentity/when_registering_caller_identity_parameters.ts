// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import { should } from 'vitest';
import { renderOpenApi } from '../../openApi/renderOpenApi.js';
import { argument } from '../modelBound/argument.js';
import { callerIdentity } from '../modelBound/callerIdentity.js';
import { compileQueries } from '../modelBound/compileQueries.js';
import { query } from '../modelBound/query.js';
import { readModel } from '../modelBound/readModel.js';
import { callerServer, Mine } from './given/a_caller_identity_host.js';
import { ArcServer } from '../../ArcServer.js';
import { split } from './given/a_caller_identity_host.js';

should();

const names = ['page_size', 'sort_by', 'wait_for_first_result', 'wait-for-first-result', 'expected_rehearsal', '_cratis_ui_culture', 'page', 'pageSize', 'sortBy', 'sortDirection', 'waitForFirstResult', 'waitForFirstResultTimeout', 'tenantId', 'rehearsal',
    'expectedRehearsal', '_cratisUiCulture', 'culture', 'queryName', 'arguments'];

function register(declare: () => unknown[], tenantParameter?: string): Error | undefined {
    @readModel()
    class Registered {
        // The success cases declare 'who' at position 1, so the method names it there for the position check.
        static run(who?: string) { return who ?? 'x'; }
    }
    try {
        const parameters = declare();
        Object.defineProperty(Registered.run, 'length', { value: parameters.filter(item => (item as { kind: string }).kind !== undefined).length });
        query(...parameters as [])(Registered, 'run', {} as never);
        const definitions = compileQueries(Registered, 'Specs', undefined, tenantParameter);
        new ArcServer({ ...split(definitions), tenancy: tenantParameter ? { queryParameter: tenantParameter } : undefined } as never);
        return undefined;
    } catch (error) { return error as Error; }
}

describe('when registering reserved caller identity names', () => {
    for (const name of names) {
        for (const spelling of [name, name.toUpperCase(), name.toLowerCase()]) {
            it(`should reject '${spelling}' naming the parameter`, () => {
                const error = register(() => [callerIdentity(spelling, 'id')]);
                (error?.message ?? '').should.contain(spelling);
            });
        }
    }
    it('should reject the configured tenant parameter, case-insensitively', () => {
        (register(() => [callerIdentity('TENANT_Key', 'id')], 'tenant_key')?.message ?? '').should.contain('TENANT_Key');
    });
});

describe('when registering unsupported caller identity declarations', () => {
    const cases: [string, () => unknown[]][] = [
        ['a duplicate declaration', () => [callerIdentity('who', 'id'), callerIdentity('who', 'userName')]],
        ['a duplicate differing only in case', () => [callerIdentity('who', 'id'), callerIdentity('WHO', 'userName')]],
        ['an ordinary argument of the same name', () => [argument('who', String), callerIdentity('who', 'id')]],
        ['an ordinary argument differing in case', () => [argument('WHO', String), callerIdentity('who', 'id')]],
        ['an empty name', () => [{ kind: 'callerIdentity', name: '', part: 'id' }]],
        ['an unknown part', () => [{ kind: 'callerIdentity', name: 'who', part: 'email' }]],
        ['an unsupported option', () => [{ kind: 'callerIdentity', name: 'who', part: 'id', optional: true }]],
        ['an ordinary argument spelled differently on the wire', () => [argument('callerId', String), callerIdentity('caller_id', 'id')]],
        ['a duplicate spelled differently on the wire', () => [callerIdentity('caller_id', 'id'), callerIdentity('callerId', 'userName')]],
        ['a marker nested in the query options', () => [{ observable: false, parameters: [callerIdentity('who', 'id')] }]],
        ['a marker nested in an unknown option', () => [{ extra: { nested: callerIdentity('who', 'id') } }, callerIdentity('other', 'id')]],
        ['a marker nested in an argument option', () => [argument('x', String, { optional: true, nested: callerIdentity('who', 'id') } as never)]],
        ['a marker in an options position after the first', () => [callerIdentity('other', 'id'), { nested: callerIdentity('who', 'id') }]],
        ['a non-string name', () => [{ kind: 'callerIdentity', name: 5, part: 'id' }]]
    ];
    for (const [label, parameters] of cases) {
        it(`should fail registration for ${label}`, () => { (register(parameters) !== undefined).should.equal(true); });
    }
    it('should accept a well formed declaration', () => { (register(() => [callerIdentity('who', 'id')]) === undefined).should.equal(true); });
});

describe('when exposing a query with caller identity parameters', () => {
    let server: ArcServer;
    beforeEach(() => { server = callerServer(); });
    it('should not expose the parameters in the OpenAPI document', () => {
        const text = JSON.stringify(renderOpenApi([], server.queries, {}));
        [text.includes('userId'), text.includes('userName'), text.includes('filter')].should.deep.equal([false, false, true]);
    });
    it('should not accept the parameters as wire arguments', () => {
        const schema = server.queries.find(item => item.name === 'current')!.schema as unknown as { shape: Record<string, unknown> };
        Object.keys(schema.shape).should.deep.equal(['filter']);
    });
    it('should keep the type usable', () => { (Mine !== undefined).should.equal(true); });
});

describe('when registering a caller identity over a slot that is not a string', () => {
    const original = (Reflect as { getMetadata?: unknown }).getMetadata;
    afterEach(() => { (Reflect as { getMetadata?: unknown }).getMetadata = original; });
    const emit = (types: unknown[]) => { (Reflect as { getMetadata?: unknown }).getMetadata = (key: string) => key === 'design:paramtypes' ? types : undefined; };

    it('should fail registration for a number slot, naming the parameter', () => {
        emit([Number]);
        (register(() => [callerIdentity('who', 'id')])?.message ?? '').should.contain('who');
    });
    it('should accept a string slot', () => {
        emit([String]);
        (register(() => [callerIdentity('who', 'id')]) === undefined).should.equal(true);
    });
});
