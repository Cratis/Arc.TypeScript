// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import { should, vi } from 'vitest';
import { withGeneratedMetadata } from '../../reflection/registerGeneratedMetadata.js';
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

const example = 'example';
function methodKey(value: 'example'): 'example' { return value; }

const computed = { [methodKey(example)](data: string) { return data; } };
const methods = {
    ['example'](data: string) { return data; },
    'literal-name'(owner: string) { return owner; },
    *generate(owner: string) { yield owner; },
    get value() { return 'value'; },
    set value(owner: string) { void owner; }
};

describe('when a generated caller-identity declaration has an unverifiable signature', () => {
    @readModel()
    class Generated {}

    it('should refuse registration instead of trusting the generated position', () => {
        Object.defineProperty(Generated, 'example', Object.getOwnPropertyDescriptor(computed, 'example')!);
        const metadata = new Map([[Generated, { queryMethods: new Map([['example', {
            generated: true, observable: false, parameters: [callerIdentity('example', 'id')]
        }]]) }]]);
        (() => withGeneratedMetadata(metadata, () => compileQueries(Generated, 'Specs'))).should.throw(Error);
    });
});

for (const [label, method] of [['a literal key', methods.example], ['a call in the key', Object.values(computed)[0]!]] as const) {
    describe(`when a caller-identity declaration names a computed property with ${label} rather than its parameter`, () => {
        it('should refuse registration', () => {
            (register(() => [callerIdentity('example', 'id')], method) instanceof Error).should.equal(true);
        });
    });
}

describe('when a caller identity is declared on a class field', () => {
    @readModel()
    class FieldQuery {
        static run = (owner: string): string => owner;
    }

    @readModel()
    class FunctionFieldQuery {
        static run = function (owner: string): string { return owner; };
    }

    for (const [label, type] of [['an arrow', FieldQuery], ['a function expression', FunctionFieldQuery]] as const) {
        it(`should refuse registration for ${label}`, () => {
            query(callerIdentity('owner', 'id'))(type, 'run', {} as never);
            (() => compileQueries(type, 'Specs')).should.throw(Error);
        });
    }
});

const unsupported: [string, (...parameters: never[]) => unknown][] = [
    ['a string-literal method name', methods['literal-name']],
    ['a default value', function run(owner: string, fallback = '') { return owner || fallback; }],
    ['a generator', methods.generate],
    ['a getter', Object.getOwnPropertyDescriptor(methods, 'value')!.get!],
    ['a setter', Object.getOwnPropertyDescriptor(methods, 'value')!.set!]
];

for (const [label, method] of unsupported) {
    describe(`when declaring a caller identity with ${label}`, () => {
        it('should refuse registration', () => {
            (register(() => [callerIdentity('owner', 'id')], method) instanceof Error).should.equal(true);
        });
    });
}

class NamedMethods {
    static async run(/* first */ limit: string, owner: string): Promise<string[]> { return [limit, owner]; }
    run(limit: string, owner: string): string[] { return [limit, owner]; }
}

describe('when a caller identity is declared on a single-identifier arrow', () => {
    for (const [source, name] of [['owner => owner', 'owner'], ['async owner => owner', 'owner'], ['async => async', 'async']] as const) {
        it(`should bind the parameter in ${source}`, () => {
            // Parse at runtime so the test transformer cannot add parentheses to the signature.
            // eslint-disable-next-line @typescript-eslint/no-implied-eval, no-new-func
            const method = new Function(`return ${source};`)() as (...parameters: never[]) => unknown;
            (register(() => [callerIdentity(name, 'id')], method) === undefined).should.equal(true);
        });
    }
});

describe('when a caller identity is declared on a private method installed in a public slot', () => {
    class PrivateMethod {
        static #run(owner: string): string { return owner; }
        static readonly method = this.#run;
    }

    it('should accept a private method name', () => {
        (register(() => [callerIdentity('owner', 'id')], PrivateMethod.method) === undefined).should.equal(true);
    });

    it('should refuse a private identifier in a parameter position', () => {
        const method = (owner: string, other: string) => [owner, other];
        const toString = Function.prototype.toString;
        // JavaScript cannot create this signature, so simulate malformed runtime source for this fixture only.
        const source = vi.spyOn(Function.prototype, 'toString').mockImplementation(function (this: unknown) {
            return this === method ? '#run(owner, #other) {}' : Reflect.apply(toString, this, []);
        });
        try {
            (register(() => [callerIdentity('owner', 'id'), argument('other', String)], method) instanceof Error).should.equal(true);
        } finally {
            source.mockRestore();
        }
    });
});

const supported: [string, (...parameters: never[]) => unknown][] = [
    ['a static async method', NamedMethods.run],
    ['an instance method', NamedMethods.prototype.run],
    ['a parenthesized arrow', (limit: string, owner: string,) => [limit, owner]],
    ['an async parenthesized arrow', async (limit: string, owner: string) => [limit, owner]]
];

for (const [label, method] of supported) {
    describe(`when declaring matching positions on ${label}`, () => {
        it('should accept registration', () => {
            (register(() => [argument('limit', String), callerIdentity('owner', 'id')], method) === undefined).should.equal(true);
        });
    });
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

for (const [label, names] of [['a repeated name', ['callerId', 'callerId']], ['two spellings of one name', ['caller_id', 'callerId']]] as const) {
    describe(`when the method repeats a caller-identity parameter with ${label}`, () => {
        it('should refuse registration', () => {
            // Only a sloppy-mode function can repeat a parameter name; the last one binds at runtime.
            // eslint-disable-next-line @typescript-eslint/no-implied-eval, no-new-func
            const method = new Function(...names, 'return callerId;') as (...parameters: never[]) => unknown;
            (register(() => [callerIdentity('callerId', 'id'), argument('other', String)], method) !== undefined).should.equal(true);
        });
    });
}
