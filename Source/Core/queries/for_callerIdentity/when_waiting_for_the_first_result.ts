
import { should } from 'vitest';
import { exchange } from '../../http/for_runArc/given/a_node_host.js';
import { as, callerHost, invocations, refusedCallers } from './given/a_caller_identity_host.js';

should();

describe('when an identified caller waits for the first result of an observable query', () => {
    let status: number; let data: { userId: string; userName: string };
    beforeEach(async () => {
        const hub = await callerHost();
        try {
            const response = await exchange(hub.port, `${hub.route('live')}?waitForFirstResult=true&USERID=evil&username=evil`, 'GET', as('alice'));
            status = response.status; data = JSON.parse(response.body).data;
        } finally { await hub.close(); }
    });
    it('should succeed', () => { status.should.equal(200); });
    it('should fill the identity from the principal', () => { [data.userId, data.userName].should.deep.equal(['sub-alice', 'alice@example.com']); });
});

for (const who of refusedCallers) {
    describe(`when ${who} waits for the first result of an observable query`, () => {
        let status: number;
        beforeEach(async () => {
            const hub = await callerHost();
            try { ({ status } = await exchange(hub.port, `${hub.route('live')}?waitForFirstResult=true&userId=evil`, 'GET', as(who))); }
            finally { await hub.close(); }
        });
        it('should be forbidden', () => { status.should.equal(403); });
        it('should not invoke the query', () => { invocations.length.should.equal(0); });
    });
}
