
import { should } from 'vitest';
import { as, callerHost, invocations, refusedCallers } from './given/a_caller_identity_host.js';
import { frames } from '../../http/for_runArc/given/an_sse_hub.js';

should();

describe('when an identified caller opens a direct SSE stream with a spoofed identity', () => {
    let data: { userId: string; userName: string };
    beforeEach(async () => {
        const hub = await callerHost();
        try {
            const stream = frames(await fetch(`${hub.origin}${hub.route('live')}?USERID=evil&userName=evil`,
                { headers: { ...as('alice'), accept: 'text/event-stream' } }));
            data = ((await stream.next()) as unknown as { data: { userId: string; userName: string } }).data;
            await stream.cancel();
        } finally { await hub.close(); }
    });
    it('should fill the identity from the principal', () => { [data.userId, data.userName].should.deep.equal(['sub-alice', 'alice@example.com']); });
});

for (const who of refusedCallers) {
    describe(`when ${who} opens a direct SSE stream with a malformed paging value`, () => {
        let status: number;
        beforeEach(async () => {
            const hub = await callerHost();
            try {
                const response = await fetch(`${hub.origin}${hub.route('live')}?page=abc&userId=evil`,
                    { headers: { ...as(who), accept: 'text/event-stream' } });
                status = response.status;
                await response.body?.cancel();
            } finally { await hub.close(); }
        });
        it('should be forbidden', () => { status.should.equal(403); });
        it('should not invoke the query', () => { invocations.length.should.equal(0); });
    });
}
