// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import { afterEach, beforeEach, describe, it, should } from 'vitest';
import type { ArcServer } from '../ArcServer.js';
import { aRehearsingServer, caller, send } from './given/a_rehearsing_server.js';

should();
describe('when discovering rehearsals outside Development', () => {
    let server: ArcServer;
    let rehearsals: object;
    let model: Record<string, unknown>;
    let identity: Record<string, unknown>;
    let anonymous: number;
    beforeEach(async () => {
        ({ server } = aRehearsingServer('Production', { allowRehearsalSwitching: true }));
        const tester = caller('tess', 'Tester');
        rehearsals = await (await send(server, '/.cratis/rehearsals', tester, 'GET'))!.json();
        model = await (await send(server, '/.cratis/availability/model', tester, 'GET'))!.json();
        identity = await (await send(server, '/.cratis/me', { ...tester, 'x-cratis-rehearsal': 'Staging' }, 'GET'))!.json();
        anonymous = (await send(server, '/.cratis/rehearsals', {}, 'GET'))!.status;
    });
    afterEach(() => server.dispose());

    it('should list the declared rehearsals, their presets and whether the caller may select them', () => rehearsals.should.deep.equal([
        { name: 'Staging', description: 'Against the partners\' test systems', grants: ['Plus'], suspends: ['Fleet/Billing'], access: 'selectable' },
        { name: 'Demo', description: '', grants: [], suspends: [], access: 'forbidden' }]));
    it('should protect the listing like every discovery endpoint', () => anonymous.should.equal(401));
    it('should give the entries overrides are encoded against', () => model.entries!.should.deep.equal([
        'audience:Plus', 'audience:Preview', 'audience:Rehearsers', 'audience:Testers', 'part:Fleet', 'part:Fleet/Billing', 'part:Fleet/Billing/Pay', 'part:Fleet/Vessels', 'part:Fleet/Vessels/Dock']));
    it('should version the entries', () => (model.manifestVersion as string).should.match(/^[0-9a-f]{16}$/));
    it('should report the current rehearsal of the caller', () => identity.rehearsal!.should.equal('Staging'));
    it('should report what the caller can switch', () => identity.switching!.should.deep.equal({
        tenant: 'fixed', rehearsal: 'selectable', user: 'fixed', overrides: 'narrow' }));
});

describe('when discovering what a caller no rehearsal is open to can switch', () => {
    let server: ArcServer;
    let identity: Record<string, unknown>;
    let rehearsals: object;
    beforeEach(async () => {
        ({ server } = aRehearsingServer('Production', { allowRehearsalSwitching: true }));
        identity = await (await send(server, '/.cratis/me', caller('olga', 'Tester'), 'GET'))!.json();
        rehearsals = (await (await send(server, '/.cratis/rehearsals', caller('olga', 'Tester'), 'GET'))!.json() as { access: string }[]).map(_ => _.access);
    });
    afterEach(() => server.dispose());

    it('should report production', () => (identity.rehearsal === null).should.equal(true));
    it('should report that rehearsals are not allowed', () => identity.switching!.should.deep.equal({
        tenant: 'fixed', rehearsal: 'not-allowed', user: 'fixed', overrides: 'none' }));
    it('should tell which rehearsal is not available and which is forbidden', () => rehearsals.should.deep.equal(['not-available', 'forbidden']));
});
