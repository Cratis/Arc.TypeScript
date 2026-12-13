// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import { currentContext, currentRehearsal, RehearsalConfiguration } from '@cratis/arc.core';
import { given } from '../given.js';
import { an_activator } from './given/an_activator.js';
import { ActivatedReactor } from './given/artifacts.js';

const configuration = new RehearsalConfiguration({ PartnerApi: { BaseUrl: 'https://api.partner.com' },
    rehearsals: { Staging: { PartnerApi: { BaseUrl: 'https://sandbox.partner.com' } } } });

const observe = async (context: an_activator, namespace: string) => {
    context.namespace = namespace;
    let observed: { tenant: string | undefined; rehearsal: string | undefined; baseUrl: unknown } | undefined;
    await context.deliver(ActivatedReactor, context.events(crypto.randomUUID()), artifact => Promise.resolve(artifact.run!(() => {
        const rehearsal = currentRehearsal().rehearsal?.name;
        observed = { tenant: currentContext()!.tenantId, rehearsal, baseUrl: (configuration.section('PartnerApi', rehearsal) as { BaseUrl: string }).BaseUrl };
    }, context.invocation())));
    return observed!;
};

describe('when handling events appended in a rehearsal', given(an_activator, context => {
    let declared: Awaited<ReturnType<typeof observe>>;
    let undeclared: Awaited<ReturnType<typeof observe>>;
    let branchOfMain: Awaited<ReturnType<typeof observe>>;
    beforeEach(async () => {
        context.options = { rehearsals: [{ name: 'Staging' }] };
        await context.build();
        declared = await observe(context, 'tenant-a~staging');
        undeclared = await observe(context, 'tenant-a~retired');
        branchOfMain = await observe(context, 'tenant-a~main~abcdefghij');
    });
    afterEach(() => context.dispose());
    it('should run for the tenant of the production namespace', () => declared.tenant!.should.equal('tenant-a'));
    it('should run in the declared rehearsal', () => declared.rehearsal!.should.equal('Staging'));
    it('should resolve the rehearsal\'s configuration', () => declared.baseUrl!.should.equal('https://sandbox.partner.com'));
    it('should still run a rehearsal the application no longer declares as a rehearsal', () => undeclared.rehearsal!.should.equal('retired'));
    it('should fall back to production\'s configuration for it', () => undeclared.baseUrl!.should.equal('https://api.partner.com'));
    it('should run a branch of main in production', () => (branchOfMain.rehearsal === undefined).should.be.true);
}));
