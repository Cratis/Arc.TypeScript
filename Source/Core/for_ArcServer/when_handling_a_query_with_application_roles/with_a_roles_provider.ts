// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import { beforeEach, afterEach, describe, it, should } from 'vitest';
import { z } from 'zod';
import { ArcServer } from '../../ArcServer.js';
import { AuthenticationStatus } from '../../authentication/AuthenticationStatus.js';
import { rolesFailed, rolesProvided } from '../../authentication/RolesProvider.js';
import { defineQuery } from '../../queries/defineQuery.js';
import { identityGet } from '../given/an_identity_request.js';

should();

const queries = [defineQuery({ name: 'Reports', schema: z.object({}), authorization: { roles: ['Editor'] }, perform: () => 'granted' })];
const handler = () => ({ status: AuthenticationStatus.Authenticated as const, principal: { id: 'ada', roles: ['Viewer'], isAuthenticated: true } });

describe('when handling a query that needs a role the application grants', () => {
    let server: ArcServer;
    let granted: number;
    let refused: number;
    beforeEach(async () => {
        server = new ArcServer({ authentication: [handler], rolesProviders: [() => rolesProvided(['Editor'])], queries });
        granted = (await identityGet(server, '/api/reports'))!.status;
        await server.dispose();
        server = new ArcServer({ authentication: [handler], queries });
        refused = (await identityGet(server, '/api/reports'))!.status;
    });
    afterEach(async () => { await server.dispose(); });

    it('should authorize by the role the provider added', () => granted.should.equal(200));
    it('should not authorize without the provider', () => refused.should.equal(403));
});

describe('when handling a query and the roles cannot be determined', () => {
    let server: ArcServer;
    let status: number;
    beforeEach(async () => {
        server = new ArcServer({ authentication: [handler], rolesProviders: [() => rolesFailed('access unavailable')], queries });
        status = (await identityGet(server, '/api/reports'))!.status;
    });
    afterEach(async () => { await server.dispose(); });

    it('should refuse the request as not authenticated', () => status.should.equal(401));
});
