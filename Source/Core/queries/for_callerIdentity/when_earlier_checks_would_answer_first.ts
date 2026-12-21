// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import { should } from 'vitest';
import { availableFor } from '../../availability/AvailabilityExpression.js';
import { InMemoryAvailability } from '../../availability/sources.js';
import { TenantResolverType } from '../../tenancy/TenantResolverType.js';
import { exchange } from '../../http/for_runArc/given/a_node_host.js';
import { as, callerHost, callerServer, contextFor, invocations } from './given/a_caller_identity_host.js';

should();

// A query that reads the caller's identity refuses an unidentified caller before availability, tenant resolution and the generic
// anonymous challenge (as .NET does for queries). A query without the marker keeps every one of those answers.
const memory = new InMemoryAvailability();
const gateDown = { availability: { audienceSource: { grants: () => { throw new Error('the audience store is down'); } },
    suspensionSource: memory, definition: { scopes: [{ namespace: 'Samples', gate: availableFor('Plus') }] } } };
const tenantRequired = { tenancy: { resolverType: TenantResolverType.Header, httpHeader: 'x-tenant', required: true } };

const cases: { name: string; extra: object; route: string; anonymous: number; identified: number }[] = [
    { name: 'a failing availability gate', extra: gateDown, route: 'current', anonymous: 403, identified: 503 },
    { name: 'a missing required tenant', extra: tenantRequired, route: 'current', anonymous: 403, identified: 400 },
    { name: 'an authorize declaration', extra: {}, route: 'marked', anonymous: 403, identified: 200 }
];
const controls: { name: string; extra: object; route: string; anonymous: number }[] = [
    { name: 'a failing availability gate', extra: gateDown, route: 'plain', anonymous: 503 },
    { name: 'a missing required tenant', extra: tenantRequired, route: 'plain', anonymous: 400 },
    { name: 'an authorize declaration', extra: {}, route: 'unmarked', anonymous: 401 }
];

async function status(extra: object, route: string, who?: string): Promise<{ status: number; calls: number }> {
    const hub = await callerHost(extra);
    try {
        const response = await exchange(hub.port, hub.route(route), 'GET', who ? as(who) : {});
        return { status: response.status, calls: invocations.length };
    } finally { await hub.close(); }
}

for (const { name, extra, route, anonymous, identified } of cases) {
    describe(`when an anonymous caller queries a caller identity query behind ${name}`, () => {
        let outcome: { status: number; calls: number };
        beforeEach(async () => { outcome = await status(extra, route); });
        it(`should be ${anonymous}`, () => { outcome.status.should.equal(anonymous); });
        it('should not invoke the query', () => { outcome.calls.should.equal(0); });
    });
    describe(`when an identified caller queries a caller identity query behind ${name}`, () => {
        let outcome: { status: number; calls: number };
        beforeEach(async () => { outcome = await status(extra, route, 'alice'); });
        it(`should keep the ordinary answer ${identified}`, () => { outcome.status.should.equal(identified); });
    });
}

for (const { name, extra, route, anonymous } of controls) {
    describe(`when an anonymous caller queries a query without the marker behind ${name}`, () => {
        let outcome: { status: number };
        beforeEach(async () => { outcome = await status(extra, route); });
        it(`should keep the ordinary answer ${anonymous}`, () => { outcome.status.should.equal(anonymous); });
    });
}

describe('when an anonymous caller performs a caller identity query directly behind a failing availability gate', () => {
    let marked: { isAuthorized: boolean; calls: number };
    beforeEach(async () => {
        const arc = callerServer(gateDown);
        const run = async (name: string) => await arc.performQuery(`Samples.Mine.${name}`, {}, contextFor('anonymous'));
        marked = { isAuthorized: (await run('current')).isAuthorized, calls: invocations.length };
    });
    it('should be unauthorized', () => { marked.isAuthorized.should.equal(false); });
    it('should not invoke the query', () => { marked.calls.should.equal(0); });
});
