// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import { should, vi } from 'vitest';
import { z } from 'zod';
import { frames, streamPath } from '../../../http/for_runArc/given/an_sse_hub.js';
import { RehearsalHeaders } from '../../../rehearsals/RehearsalHeaders.js';
import { TenantResolverType } from '../../../tenancy/TenantResolverType.js';
import { callerServer, Mine, principals, split } from '../../for_callerIdentity/given/a_caller_identity_host.js';
import { queryName } from '../../for_callerIdentity/given/hub_payloads.js';
import { compileQueries } from '../../modelBound/compileQueries.js';
import { CurrentValueSubject } from '../CurrentValueSubject.js';
import { defineObservableQuery } from '../defineObservableQuery.js';
import { HubFrameType } from '../HubFrameType.js';

should();

const path = `http://localhost${streamPath}`;
const tenantHeader = 'x-tenant';
const headers = { [tenantHeader]: 'north' };

function setup() {
    const values = CurrentValueSubject.of([1]);
    let stopped = 0;
    const active = defineObservableQuery({ name: 'Active', schema: z.object({}), observe: () => ({
        subscribe(observer: Parameters<typeof values.subscribe>[0]) {
            const subscription = values.subscribe(observer);
            return { unsubscribe() { subscription.unsubscribe(); stopped++; } };
        }
    }) });
    const server = callerServer({
        environmentName: 'Development', rehearsals: [{ name: 'staging' }],
        tenancy: { resolverType: TenantResolverType.Header, httpHeader: tenantHeader, required: true },
        observableQueries: [...split(compileQueries(Mine, 'Samples')).observableQueries!, active]
    });
    return { server, values, get stopped() { return stopped; } };
}

async function connect(owner: string) {
    const fixture = setup();
    const connected = await fixture.server.handle(new Request(path, { headers }), { principal: principals[owner] });
    const stream = frames(connected!);
    const connectionId = (await stream.next())!.payload;
    async function post(caller: string, changes: Record<string, string> = {}, revision = 1, name = queryName, queryId = 'q') {
        const response = await fixture.server.handle(new Request(`${path}/subscribe`, {
            method: 'POST', headers: { ...headers, ...changes, 'content-type': 'application/json' },
            body: JSON.stringify({ connectionId, queryId, revision, request: { queryName: name } })
        }), { principal: principals[caller] });
        return response!.status;
    }
    return { fixture, post, stream, async close() {
        try { await stream.cancel(); } finally { await fixture.server.dispose(); }
    } };
}

const hidden: { reason: string; changes: Record<string, string>; caller: string }[] = [
    { reason: 'an invalid tenant', changes: { [tenantHeader]: 'not a tenant' }, caller: 'noSubject' },
    { reason: 'a rehearsal mismatch', changes: { [RehearsalHeaders.expectedRehearsal]: 'another-rehearsal' }, caller: 'noSubject' },
    { reason: 'another tenant for the same principal ID', changes: { [tenantHeader]: 'south' }, caller: 'noSubject' },
    { reason: 'another rehearsal for the same principal ID', changes: { [RehearsalHeaders.rehearsal]: 'staging' }, caller: 'noSubject' },
    { reason: 'a different caller', changes: {}, caller: 'anonymous' },
    { reason: 'an invalid tenant for an identified caller', changes: { [tenantHeader]: 'not a tenant' }, caller: 'alice' },
    { reason: 'a rehearsal mismatch for an identified caller', changes: { [RehearsalHeaders.expectedRehearsal]: 'another-rehearsal' }, caller: 'alice' }
];

for (const { reason, changes, caller } of hidden) {
    describe(`when a marked hub POST has ${reason}`, () => {
        it('should hide the connection without sending a frame', async () => {
            const hub = await connect('noSubject');
            try {
                const status = await hub.post(caller, changes);
                const next = hub.stream.next();
                (await hub.post('noSubject', {}, 1, 'Active', 'sentinel')).should.equal(200);
                (await next)!.should.include({ type: HubFrameType.QueryResult, queryId: 'sentinel' });
                status.should.equal(404);
            } finally { await hub.close(); }
        });
    });
}

describe('when an unidentified caller sends a marked hub POST in the matching scope', () => {
    it('should refuse the subscription and send its Unauthorized frame', async () => {
        const hub = await connect('alice');
        try {
            (await hub.post('noSubject')).should.equal(403);
            (await hub.stream.next())!.should.deep.equal({ type: HubFrameType.Unauthorized, queryId: 'q', revision: 1 });
        } finally { await hub.close(); }
    });
});

for (const [label, revision] of [['duplicate', 2], ['stale', 1]] as const) {
    describe(`when an unidentified caller sends a marked hub POST at a ${label} revision`, () => {
        it('should ignore the refusal and keep the current subscription delivering results', async () => {
            const hub = await connect('alice');
            try {
                (await hub.post('alice', {}, 2, 'Active')).should.equal(200);
                (await hub.stream.next())!.should.include({ type: HubFrameType.QueryResult, revision: 2 });
                const status = await hub.post('noSubject', {}, revision);
                hub.fixture.values.next([2]);
                (await hub.stream.next())!.should.include({ type: HubFrameType.QueryResult, revision: 2 });
                status.should.equal(200);
            } finally { await hub.close(); }
        });
    });
}

describe('when an unidentified caller sends a marked hub POST at a newer revision', () => {
    it('should stop the old subscription and send Unauthorized for the new revision', async () => {
        const hub = await connect('alice');
        try {
            (await hub.post('alice', {}, 1, 'Active')).should.equal(200);
            (await hub.stream.next())!.should.include({ type: HubFrameType.QueryResult, revision: 1 });
            (await hub.post('noSubject', {}, 2)).should.equal(403);
            (await hub.stream.next())!.should.deep.equal({ type: HubFrameType.Unauthorized, queryId: 'q', revision: 2 });
            await vi.waitFor(() => hub.fixture.stopped.should.equal(1));
        } finally { await hub.close(); }
    });
});
