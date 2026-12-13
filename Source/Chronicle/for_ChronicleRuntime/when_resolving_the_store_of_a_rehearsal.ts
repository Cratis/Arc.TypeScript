// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import { TenantIdIsNotAValidNamespace } from '../rehearsals/RehearsalNamespaces.js';
import { a_runtime_with_rehearsals } from './given/a_runtime_with_rehearsals.js';

describe('when resolving the event store of work in a rehearsal', () => {
    let given: a_runtime_with_rehearsals;
    let namespaces: string[];
    let invalidTenant: unknown;
    beforeEach(async () => {
        given = new a_runtime_with_rehearsals();
        namespaces = [];
        for (const [tenant, rehearsal] of [['acme', 'Staging'], ['acme', 'Staging'], [undefined, 'Demo'], ['acme', undefined]] as const)
            namespaces.push((await given.runtime.getStore(given.context(tenant, rehearsal))).namespace.value);
        invalidTenant = await given.runtime.getStore(given.context('acme~staging')).catch((error: unknown) => error);
    });
    it('should address the rehearsal inside the tenant\'s namespace', () => namespaces.should.deep.equal(['acme~staging', 'acme~staging', 'Default~demo', 'acme']));
    it('should register each rehearsal once per namespace, with its merge setting', () => given.registered.should.deep.equal([
        { namespace: 'acme', rehearsal: 'Staging', allowMerge: true }, { namespace: 'Default', rehearsal: 'Demo', allowMerge: false }]));
    it('should refuse a tenant that addresses a rehearsal itself', () => invalidTenant!.should.be.instanceOf(TenantIdIsNotAValidNamespace));
});

describe('when registering a rehearsal with Chronicle fails', () => {
    let given: a_runtime_with_rehearsals;
    let namespace: string;
    beforeEach(async () => {
        given = new a_runtime_with_rehearsals();
        given.failRegistrations = 1;
        namespace = (await given.runtime.getStore(given.context('acme', 'Staging'))).namespace.value;
        await given.runtime.getStore(given.context('acme', 'Staging'));
    });
    it('should still run the work in the rehearsal', () => namespace.should.equal('acme~staging'));
    it('should report the failure', () => given.reported.length.should.equal(1));
    it('should try again on the next use', () => given.registered.should.deep.equal([{ namespace: 'acme', rehearsal: 'Staging', allowMerge: true }]));
});

describe('when registering every rehearsal at startup', () => {
    let given: a_runtime_with_rehearsals;
    beforeEach(async () => {
        given = new a_runtime_with_rehearsals();
        await given.runtime.rehearsals.registerAll('Default', given.rehearsals.all);
    });
    it('should register each with its merge setting', () => given.registered.map(_ => [_.rehearsal, _.allowMerge]).should.deep.equal([['Staging', true], ['Demo', false]]));
    it('should open each rehearsal\'s event store so its reactors run', () => given.opened.should.include.members(['Default~staging', 'Default~demo']));
});
