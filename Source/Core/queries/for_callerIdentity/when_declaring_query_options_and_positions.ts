// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import { should } from 'vitest';
import { argument } from '../modelBound/argument.js';
import { callerIdentity } from '../modelBound/callerIdentity.js';
import { compileQueries } from '../modelBound/compileQueries.js';
import { query } from '../modelBound/query.js';
import { readModel } from '../modelBound/readModel.js';
import type { ParameterCallerIdentity } from '../modelBound/ParameterCallerIdentity.js';

should();

function attempt(declare: () => unknown[]): Error | undefined {
    try { query(...declare() as [])(class {}, 'run', {} as never); return undefined; } catch (error) { return error as Error; }
}

describe('when declaring query options without a marker', () => {
    const options = { observable: false, tag: 'x' };
    it('should accept options held in a variable with an unknown key', () => {
        (attempt(() => [options]) === undefined).should.equal(true);
    });
    it('should accept options with an unknown key before a caller identity', () => {
        (attempt(() => [options, callerIdentity('who', 'id')]) === undefined).should.equal(true);
    });
});

describe('when declaring query options that hide a marker', () => {
    const marker = callerIdentity('who', 'id');
    const getter = { observable: false, get hidden(): ParameterCallerIdentity { return marker; } };
    const cases: [string, () => unknown[]][] = [
        ['an inherited property', () => [Object.create({ hidden: marker }) as object]],
        ['an inherited getter', () => [Object.create(getter) as object]],
        ['an own getter', () => [getter]],
        ['an inherited property deeper in the chain', () => [Object.create(Object.create({ nested: { marker } })) as object]]
    ];
    for (const [label, declare] of cases) {
        it(`should refuse ${label}`, () => {
            (attempt(declare)?.message ?? '').should.contain('callerIdentity marker');
        });
    }
});

// The value is injected by position, so a declaration order that differs from the method's would hand the claim to the wrong parameter.
function register(declare: () => unknown[], method: (...parameters: never[]) => unknown): Error | undefined {
    @readModel()
    class Registered {}
    Object.defineProperty(Registered, 'run', { value: method });
    try {
        query(...declare() as [])(Registered, 'run', {} as never);
        compileQueries(Registered, 'Specs');
        return undefined;
    } catch (error) { return error as Error; }
}

describe('when a caller identity is declared in another position than its method parameter', () => {
    const declared = () => [argument('limit', String), callerIdentity('owner', 'id')];
    it('should fail registration when the order is reversed', () => {
        (register(declared, function run(owner: string, limit: string) { return [owner, limit]; })?.message ?? '').should.contain('owner');
    });
    it('should accept the matching order', () => {
        (register(declared, function run(limit: string, owner: string) { return [limit, owner]; }) === undefined).should.equal(true);
    });
});

function wrap(method: (limit: string, owner: string) => string[]) {
    return new Proxy(method, {});
}

class WrappedQuery {
    @wrap
    static run(limit: string, owner: string): string[] { return [limit, owner]; }
}

const unverifiable: [string, (...parameters: never[]) => unknown][] = [
    ['a destructured parameter', function run(limit: string, { owner }: { owner: string }) { return [limit, owner]; }],
    ['a bound method', function run(limit: string, owner: string) { return [limit, owner]; }.bind(undefined)],
    ['a native function', Object.is],
    ['a decorator that hides the parameter list', WrappedQuery.run]
];

describe('when the method parameter at a caller-identity position cannot be verified', () => {
    const declared = () => [argument('limit', String), callerIdentity('owner', 'id')];
    for (const [label, method] of unverifiable) {
        it(`should refuse registration for ${label}`, () => {
            (register(declared, method) instanceof Error).should.equal(true);
        });
    }
});
