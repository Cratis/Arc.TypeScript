
import { should } from 'vitest';
import { exchange } from '../../http/for_runArc/given/a_node_host.js';
import { as, callerHost, invocations, refusedCallers } from './given/a_caller_identity_host.js';

should();

const identified: { who: string; userId: string; userName: string }[] = [
    { who: 'alice', userId: 'sub-alice', userName: 'alice@example.com' },
    { who: 'nameOnly', userId: 'sub-bob', userName: 'Bob Name' },
    { who: 'padded', userId: '  sub-pat  ', userName: '  pat@example.com  ' }
];

for (const { who, userId, userName } of identified) {
    for (const spoof of ['', '&userId=evil&userName=evil', '&USERID=evil&USERNAME=evil&userid=evil2']) {
        describe(`when ${who} queries over GET with spoofed identity '${spoof}'`, () => {
            let status: number; let data: { userId: string; userName: string; filter?: string };
            beforeEach(async () => {
                const hub = await callerHost();
                try {
                    const response = await exchange(hub.port, `${hub.route('current')}?filter=x${spoof}`, 'GET', as(who));
                    status = response.status; data = JSON.parse(response.body).data;
                } finally { await hub.close(); }
            });
            it('should succeed', () => { status.should.equal(200); });
            it('should fill the id from the sub claim, never principal.id', () => { data.userId.should.equal(userId); });
            it('should fill the user name from preferred_username or the principal name', () => { data.userName.should.equal(userName); });
            it('should keep ordinary arguments', () => { data.filter!.should.equal('x'); });
        });
    }
}

describe('when a caller queries over the structured body with a spoofed identity', () => {
    let status: number; let data: { userId: string; userName: string };
    beforeEach(async () => {
        const hub = await callerHost();
        try {
            const response = await exchange(hub.port, hub.route('current'), 'QUERY',
                { ...as('alice'), 'content-type': 'application/json' },
                JSON.stringify({ arguments: { filter: 'x', USERID: 'evil', userName: 'evil' } }));
            status = response.status; data = JSON.parse(response.body).data;
        } finally { await hub.close(); }
    });
    it('should succeed', () => { status.should.equal(200); });
    it('should ignore the spoofed values', () => { [data.userId, data.userName].should.deep.equal(['sub-alice', 'alice@example.com']); });
});

const malformed = ['', '?page=abc', '?pageSize=-1&sortBy=x&sortDirection=sideways', '?filter=a&filter=b', '?userId=evil&userId=evil&page=x',
    '?waitForFirstResult=maybe', '?waitForFirstResultTimeout=-5'];

for (const who of refusedCallers) {
    for (const suffix of malformed) {
        for (const name of ['current', 'live']) {
            describe(`when ${who} queries ${name} over GET with '${suffix}'`, () => {
                let status: number;
                beforeEach(async () => {
                    const hub = await callerHost();
                    try { ({ status } = await exchange(hub.port, `${hub.route(name)}${suffix}`, 'GET', as(who))); }
                    finally { await hub.close(); }
                });
                it('should be refused as forbidden, never as a bad request', () => { status.should.equal(403); });
                it('should not invoke the query', () => { invocations.length.should.equal(0); });
            });
        }
    }
}

describe('when an anonymous caller queries over the structured body with a malformed envelope', () => {
    let status: number;
    beforeEach(async () => {
        const hub = await callerHost();
        try { ({ status } = await exchange(hub.port, hub.route('current'), 'QUERY', { 'content-type': 'application/json' }, '{not json')); }
        finally { await hub.close(); }
    });
    it('should be forbidden', () => { status.should.equal(403); });
    it('should not invoke the query', () => { invocations.length.should.equal(0); });
});

describe('when an identified caller repeats an ordinary argument', () => {
    let status: number;
    beforeEach(async () => {
        const hub = await callerHost();
        try { ({ status } = await exchange(hub.port, `${hub.route('current')}?filter=a&filter=b`, 'GET', as('alice'))); }
        finally { await hub.close(); }
    });
    it('should still be a bad request', () => { status.should.equal(400); });
});
