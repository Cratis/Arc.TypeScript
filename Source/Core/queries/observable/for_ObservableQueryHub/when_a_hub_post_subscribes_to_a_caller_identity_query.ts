// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import { should } from 'vitest';
import { frames, streamPath } from '../../../http/for_runArc/given/an_sse_hub.js';
import { RehearsalHeaders } from '../../../rehearsals/RehearsalHeaders.js';
import { TenantResolverType } from '../../../tenancy/TenantResolverType.js';
import { callerServer, principals } from '../../for_callerIdentity/given/a_caller_identity_host.js';
import { queryName } from '../../for_callerIdentity/given/hub_payloads.js';

should();

const path = `http://localhost${streamPath}`;
const tenantHeader = 'x-tenant';
const headers = { [tenantHeader]: 'north' };

async function subscribe(owner: string, caller: string, changes: Record<string, string>): Promise<number> {
    const server = callerServer({ tenancy: { resolverType: TenantResolverType.Header, httpHeader: tenantHeader, required: true } });
    try {
        const connected = await server.handle(new Request(path, { headers }), { principal: principals[owner] });
        const stream = frames(connected!);
        try {
            const connectionId = (await stream.next())!.payload;
            const response = await server.handle(new Request(`${path}/subscribe`, {
                method: 'POST', headers: { ...headers, ...changes, 'content-type': 'application/json' },
                body: JSON.stringify({ connectionId, queryId: 'q', revision: 1, request: { queryName } })
            }), { principal: principals[caller] });
            return response!.status;
        } finally { await stream.cancel(); }
    } finally { await server.dispose(); }
}

const cases: { gate: string; changes: Record<string, string>; status: number }[] = [
    // Hub control currently handles tenant resolution errors as internal errors.
    { gate: 'an invalid tenant', changes: { [tenantHeader]: 'not a tenant' }, status: 500 },
    { gate: 'a rehearsal mismatch', changes: { [RehearsalHeaders.expectedRehearsal]: 'another-rehearsal' }, status: 409 }
];

for (const { gate, changes, status } of cases) {
    describe(`when a marked hub POST has ${gate}`, () => {
        it('should refuse an unidentified caller as forbidden', async () => {
            (await subscribe('noSubject', 'noSubject', changes)).should.equal(403);
        });
        it('should keep the gate response for an identified caller', async () => {
            (await subscribe('alice', 'alice', changes)).should.equal(status);
        });
    });
}

describe('when an unidentified caller sends a marked hub POST for a connection they do not own', () => {
    it('should hide the connection before checking caller identity', async () => {
        (await subscribe('alice', 'anonymous', {})).should.equal(404);
    });
});
