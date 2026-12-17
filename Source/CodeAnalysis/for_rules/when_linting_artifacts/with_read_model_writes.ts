// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import { RuleTester } from '@typescript-eslint/rule-tester';
import parser from '@typescript-eslint/parser';
import { afterAll, describe, it } from 'vitest';
import { arcchr0041 } from '../../rules/arcchr0041.js';

RuleTester.afterAll = afterAll;
RuleTester.describe = describe;
RuleTester.it = it;
const filename = `${process.cwd()}/lint-fixture.ts`;
const typed = new RuleTester({ languageOptions: { parser, parserOptions: {
    projectService: { allowDefaultProject: ['lint-fixture.ts'] }, tsconfigRootDir: process.cwd()
} } });
const imports = `import type { Collection } from 'mongodb';
import type { MongoCollection } from '@cratis/arc.mongodb';
import { readModel } from '@cratis/chronicle/readModels';
import { fromEvent } from '@cratis/chronicle/projections';
`;
const models = `@readModel() class Orders { id = ''; }
class Customers { @fromEvent(Object) name = ''; }
class Plain { id = ''; }
`;

typed.run('arcchr0041', arcchr0041, {
    valid: [
        { filename, code: `${imports}${models}declare const orders: Collection<Plain>; orders.insertOne({ id: '' });` },
        { filename, code: `${imports}${models}declare const orders: Collection<Orders>; orders.find({});` },
        { filename, code: `${imports}${models}declare const orders: Collection<Orders>; orders.countDocuments({});` },
        { filename, code: `${imports}${models}declare const orders: MongoCollection<Orders>; orders.find({});` },
        { filename, code: `${imports}${models}declare const orders: MongoCollection<Plain>; orders.native.insertOne({});` },
        { filename, code: `${imports}${models}declare const raw: Collection; raw.insertOne({});` },
        { filename, code: `${imports}${models}declare const other: { insertOne(value: unknown): void }; other.insertOne({});` },
        { filename, code: `import { readModel } from 'other'; import type { Collection } from 'mongodb';
            @readModel() class Orders { id = ''; } declare const orders: Collection<Orders>; orders.insertOne({ id: '' });` }
    ],
    invalid: [
        { filename, code: `${imports}${models}declare const orders: Collection<Orders>; orders.insertOne({ id: '' });`,
            errors: [{ messageId: 'write', data: { method: 'insertOne', model: 'Orders' } }] },
        { filename, code: `${imports}${models}declare const orders: Collection<Orders>; orders.deleteMany({});`,
            errors: [{ messageId: 'write', data: { method: 'deleteMany', model: 'Orders' } }] },
        { filename, code: `${imports}${models}declare const orders: Collection<Orders>; orders.drop();`,
            errors: [{ messageId: 'write', data: { method: 'drop', model: 'Orders' } }] },
        { filename, code: `${imports}${models}declare const orders: MongoCollection<Orders>; orders.native.updateOne({}, {});`,
            errors: [{ messageId: 'write', data: { method: 'updateOne', model: 'Orders' } }] },
        { filename, code: `${imports}${models}declare const customers: Collection<Customers>; customers.bulkWrite([]);`,
            errors: [{ messageId: 'write', data: { method: 'bulkWrite', model: 'Customers' } }] }
    ]
});
