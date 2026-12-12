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
        ({ server } = aRehearsingServer('Production', { allowRehearsalSwitching: true, rehearsalRoles: 'Tester',
            overridePermission: 'narrow', overrideRoles: 'Tester' }));
        const tester = caller('tess', 'Tester');
        rehearsals = await (await send(server, '/.cratis/rehearsals', tester, 'GET'))!.json();
        model = await (await send(server, '/.cratis/availability/model', tester, 'GET'))!.json();
        identity = await (await send(server, '/.cratis/me', { ...tester, 'x-cratis-rehearsal': 'Staging' }, 'GET'))!.json();
        anonymous = (await send(server, '/.cratis/rehearsals', {}, 'GET'))!.status;
    });
    afterEach(() => server.dispose());

    it('should list the declared rehearsals and their presets', () => rehearsals.should.deep.equal([
        { name: 'Staging', description: 'Against the partners\' test systems', grants: ['Plus'], suspends: ['Fleet/Billing'] }]));
    it('should protect the listing like every discovery endpoint', () => anonymous.should.equal(401));
    it('should give the entries overrides are encoded against', () => model.entries!.should.deep.equal([
        'audience:Plus', 'audience:Preview', 'part:Fleet', 'part:Fleet/Billing', 'part:Fleet/Billing/Pay', 'part:Fleet/Vessels', 'part:Fleet/Vessels/Dock']));
    it('should version the entries', () => (model.manifestVersion as string).should.match(/^[0-9a-f]{16}$/));
    it('should report the current rehearsal of the caller', () => identity.rehearsal!.should.equal('Staging'));
    it('should report what the caller can switch', () => identity.switching!.should.deep.equal({
        tenant: 'fixed', rehearsal: 'selectable', user: 'fixed', overrides: 'narrow' }));
});

describe('when discovering what a caller without switching roles can switch', () => {
    let server: ArcServer;
    let identity: Record<string, unknown>;
    beforeEach(async () => {
        ({ server } = aRehearsingServer('Production', { allowRehearsalSwitching: true, rehearsalRoles: 'Tester' }));
        identity = await (await send(server, '/.cratis/me', caller('reid', 'Reader'), 'GET'))!.json();
    });
    afterEach(() => server.dispose());

    it('should report production', () => (identity.rehearsal === null).should.equal(true));
    it('should report that rehearsals are not allowed', () => identity.switching!.should.deep.equal({
        tenant: 'fixed', rehearsal: 'not-allowed', user: 'fixed', overrides: 'none' }));
});
