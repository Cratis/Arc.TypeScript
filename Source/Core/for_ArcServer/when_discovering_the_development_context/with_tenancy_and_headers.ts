// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import { beforeEach, describe, it, should } from 'vitest';
import { ArcServer } from '../../ArcServer.js';
import { TenantResolverType } from '../../tenancy/TenantResolverType.js';
import { identityGet } from '../given/an_identity_request.js';

should();

async function context(options: ConstructorParameters<typeof ArcServer>[0]): Promise<{ status: number; body: Record<string, unknown> }> {
    const server = new ArcServer({ environmentName: 'Development', development: true, ...options });
    try {
        const response = (await identityGet(server, '/.cratis/context'))!;
        return { status: response.status, body: await response.json() as Record<string, unknown> };
    } finally {
        await server.dispose();
    }
}

describe('when discovering the development context', () => {
    let configured: Awaited<ReturnType<typeof context>>;
    let defaults: Awaited<ReturnType<typeof context>>;
    let byQuery: Awaited<ReturnType<typeof context>>;
    let ordered: Awaited<ReturnType<typeof context>>;
    let production: unknown;

    beforeEach(async () => {
        configured = await context({
            tenancy: { httpHeader: 'x-tenant' },
            developmentContext: { replaceIdentityHeaders: true, headers: [
                { name: 'x-client-id', value: '{user.id}', description: 'The subject' }, { name: ' ', value: 'ignored' }, { name: 'x-org-id' }] }
        });
        defaults = await context({});
        byQuery = await context({ tenancy: { resolverType: TenantResolverType.Query } });
        ordered = await context({ tenancy: { sources: [TenantResolverType.Claim, TenantResolverType.Header] } });
        try { new ArcServer({ developmentContext: { headers: [] } }); } catch (error) { production = error; }
    });

    it('should name the tenant header', () => configured.body.tenantHeader!.should.equal('x-tenant'));
    it('should say the identity headers are replaced', () => configured.body.replaceIdentityHeaders!.should.equal(true));
    it('should list the named headers with their value and description', () => configured.body.headers!.should.deep.equal([
        { name: 'x-client-id', value: '{user.id}', description: 'The subject' }, { name: 'x-org-id', value: '', description: '' }]));
    it('should default to the default tenant header and no headers', () => defaults.body.should.deep.equal({
        tenantHeader: 'x-cratis-tenant-id', replaceIdentityHeaders: false, headers: [] }));
    it('should have no tenant header when the tenant is selected by a query', () => (byQuery.body.tenantHeader === null).should.equal(true));
    it('should name the header when it is one of the ordered sources', () => ordered.body.tenantHeader!.should.equal('x-cratis-tenant-id'));
    it('should restrict the headers to development mode', () => (production instanceof Error).should.equal(true));
});
