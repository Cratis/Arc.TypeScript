// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import { should } from 'vitest';
import { TenantResolverType } from '../../tenancy/TenantResolverType.js';
import { prepareObservableUpgrade } from '../observable/prepareObservableUpgrade.js';
import { as, callerHost, callerServer, invocations } from './given/a_caller_identity_host.js';
import { encode } from './given/hub_payloads.js';

should();

// With a required tenant that the request does not carry, a query that reads the caller's identity still answers an
// unidentified caller 403; the same query for an identified caller and a query without the marker keep the tenant answer.
const tenantRequired = { tenancy: { resolverType: TenantResolverType.Header, httpHeader: 'x-tenant', required: true } };

async function singleRequest(queryName: string, who?: string): Promise<{ status: number; calls: number }> {
    const hub = await callerHost(tenantRequired);
    try {
        const subscribe = encode({ queryId: 'q', revision: 1, request: { queryName } });
        const response = await fetch(`${hub.origin}/.cratis/queries/sse?subscribe=${subscribe}`, { headers: who ? as(who) : {} });
        await response.body?.cancel();
        return { status: response.status, calls: invocations.length };
    } finally { await hub.close(); }
}

async function directSocket(route: string, who?: string): Promise<number> {
    const arc = callerServer(tenantRequired);
    const path = arc.queries.find(item => item.name === route)!.route;
    const principal = who === undefined ? undefined : (await import('./given/a_caller_identity_host.js')).principals[who];
    return (await prepareObservableUpgrade(arc, new Request(`http://127.0.0.1${path}`, { headers: { upgrade: 'websocket' } }),
        principal ? { principal } : {})).status;
}

describe('when an anonymous caller subscribes with a single GET and the required tenant is missing', () => {
    let marked: { status: number; calls: number }; let unmarked: { status: number };
    beforeEach(async () => {
        marked = await singleRequest('Samples.Mine.live');
        unmarked = await singleRequest('Samples.Mine.plainLive');
    });
    it('should refuse the marked query as forbidden', () => { marked.status.should.equal(403); });
    it('should not invoke the marked query', () => { marked.calls.should.equal(0); });
    it('should keep the unmarked answer', () => { unmarked.status.should.not.equal(403); });
});

describe('when an identified caller subscribes with a single GET and the required tenant is missing', () => {
    let status: number;
    beforeEach(async () => { status = (await singleRequest('Samples.Mine.live', 'alice')).status; });
    it('should keep the tenant answer', () => { status.should.not.equal(403); });
});

describe('when an anonymous caller upgrades a direct WebSocket and the required tenant is missing', () => {
    let marked: number; let unmarked: number; let identified: number;
    beforeEach(async () => {
        marked = await directSocket('live');
        unmarked = await directSocket('plainLive');
        identified = await directSocket('live', 'alice');
    });
    it('should refuse the marked query as forbidden', () => { marked.should.equal(403); });
    it('should keep the unmarked answer', () => { unmarked.should.equal(400); });
    it('should keep the tenant answer for an identified caller', () => { identified.should.equal(400); });
});
