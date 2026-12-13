// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import type { ArcOptions } from '../../../ArcOptions.js';
import { resolveTenant } from '../../../tenancy/resolveTenant.js';
import { TenantRequestError } from '../../../tenancy/TenantRequestError.js';
import { TenantResolverType } from '../../../tenancy/TenantResolverType.js';
import { AuthenticationStatus } from '../../AuthenticationStatus.js';
import type { ForwardedBearerVerifier } from '../v2/ForwardedBearerVerifier.js';
import { a_v2_verifier, browserSession, realmIssuer, subject, tokenHash, v2Options, v2Request } from './given/a_v2_forwarding_ingress.js';

const token = 'eyJhbGciOiJFUzI1NiJ9.payload.signature';
const oauth = (tenant?: string) => {
    const headers: Record<string, string> = { ...browserSession({ 'x-cratis-credential-kind': 'oauth-grant' }), 'x-cratis-forwarded-token-sha256': tokenHash(token) };
    if (tenant === undefined) delete headers['x-cratis-tenant-id'];
    else headers['x-cratis-tenant-id'] = tenant;
    return v2Request({ headers }, { headers: [...Object.entries(headers), ['authorization', `Bearer ${token}`]] });
};
const bearerFor = (tenant?: string): ForwardedBearerVerifier => kind =>
    ({ kind, accountKey: { issuer: realmIssuer, subject }, principal: { id: 'from-the-bearer', roles: [], isAuthenticated: true }, tenant });

describe('when resolving the tenant of a v2 caller', () => {
    let outcomes: Record<string, string>;
    beforeEach(async () => {
        const outcome = async (request: Request, options: ArcOptions = {}, bearerVerifier?: ForwardedBearerVerifier): Promise<string> => {
            const result = await a_v2_verifier({ v2: v2Options({ bearerVerifier }) })(request);
            if (result.status !== AuthenticationStatus.Authenticated) return result.status;
            try { return `tenant:${String(await resolveTenant(options, request, result.principal))}`; }
            catch (error) { return error instanceof TenantRequestError ? `refused:${error.status}` : String(error); }
        };
        const unsigned = { ...browserSession() };
        delete unsigned['x-cratis-tenant-id'];
        outcomes = {
            signedTenant: await outcome(v2Request()),
            anotherTenant: await outcome(v2Request({ target: '/api/orders?tenantId=other-tenant' }),
                { tenancy: { sources: [TenantResolverType.Query, TenantResolverType.Header] } }),
            tenantlessWithFixedTenant: await outcome(v2Request({ headers: unsigned }), { tenancy: { resolverType: TenantResolverType.Fixed, fixedTenantId: 'tenant-test' } }),
            bearerTenant: await outcome(oauth('tenant-test'), {}, bearerFor('tenant-test')),
            tenantlessBearer: await outcome(oauth('tenant-test'), {}, bearerFor(undefined))
        };
    });
    it('should resolve the tenant the caller was verified for', () => outcomes.signedTenant!.should.equal('tenant:tenant-test'));
    it('should refuse another tenant with 401', () => outcomes.anotherTenant!.should.equal('refused:401'));
    it('should refuse a tenantless caller on a request with a tenant', () => outcomes.tenantlessWithFixedTenant!.should.equal('refused:401'));
    it('should resolve the tenant of the bearer', () => outcomes.bearerTenant!.should.equal('tenant:tenant-test'));
    it('should refuse a tenantless bearer on a request with a tenant', () => outcomes.tenantlessBearer!.should.equal('refused:401'));
});
