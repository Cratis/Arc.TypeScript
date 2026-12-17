// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import { afterEach, beforeEach, describe, it, should } from 'vitest';
import type { ArcServer } from '../../ArcServer.js';
import { aRehearsingServer, caller, dock, pay, send, type RecordedAudit } from '../given/a_rehearsing_server.js';

should();

const expecting = (expected: string, rehearsal?: string): Record<string, string> =>
    ({ 'x-cratis-expected-rehearsal': expected, ...(rehearsal === undefined ? {} : { 'x-cratis-rehearsal': rehearsal }) });

describe('when running with an expected rehearsal', () => {
    let server: ArcServer;
    let audit: RecordedAudit;
    let handled: string[];
    beforeEach(() => ({ server, audit, handled } = aRehearsingServer('Development')));
    afterEach(() => server.dispose());

    describe.each([
        ['the rehearsal it runs in', dock, expecting('staging', 'Staging')],
        ['the rehearsal it runs in, in another case and padded', dock, expecting(' STAGING ', 'Staging')],
        ['production while it runs in production', pay, expecting('production')],
        ['Production while it runs in production', pay, expecting('Production')]
    ])('that expects %s', (_, path, headers) => {
        let response: Response;
        beforeEach(async () => response = (await send(server, path, headers))!);

        it('should run the request', () => response.status.should.equal(200));
        it('should handle it', () => handled.length.should.equal(1));
    });

    describe.each([
        ['another rehearsal', dock, expecting('Demo', 'Staging'), 'Staging'],
        ['production while it runs in a rehearsal', dock, expecting('production', 'Staging'), 'Staging'],
        ['a rehearsal while it runs in production', pay, expecting('Staging'), 'production'],
        ['nothing', pay, expecting(''), 'production'],
        // A header sent more than once arrives with its values joined.
        ['production twice', pay, expecting('production, production'), 'production']
    ])('that expects %s', (_, path, headers, effective) => {
        let response: Response;
        beforeEach(async () => response = (await send(server, path, headers))!);

        it('should refuse it with 409', () => response.status.should.equal(409));
        it('should name the rehearsal it runs in', async () => (await response.json()).should.deep.equal({ refusal: 'rehearsal-mismatch', effective }));
        it('should not handle it', () => handled.should.deep.equal([]));
        it('should not audit it', () => audit.records.should.deep.equal([]));
    });

    describe('that expects a rehearsal without asking for one', () => {
        let response: Response;
        beforeEach(async () => response = (await send(server, dock, expecting('Staging')))!);

        it('should not select the rehearsal', async () => (await response.json()).effective.should.equal('production'));
    });

    describe('on an observable connection that expects another rehearsal', () => {
        let response: Response;
        beforeEach(async () => response = (await send(server, '/.cratis/queries/sse', expecting('Demo', 'Staging'), 'GET'))!);

        it('should refuse the stream with 409 before it opens', () => response.status.should.equal(409));
    });
});

describe('when running with an expected rehearsal in a rehearsal it may not use', () => {
    let server: ArcServer;
    let response: Response;
    beforeEach(async () => {
        ({ server } = aRehearsingServer('Production'));
        response = (await send(server, dock, { ...caller('tess', 'Tester'), ...expecting('Demo', 'Staging') }))!;
    });
    afterEach(() => server.dispose());

    it('should refuse the rehearsal with 403 first', () => response.status.should.equal(403));
});
