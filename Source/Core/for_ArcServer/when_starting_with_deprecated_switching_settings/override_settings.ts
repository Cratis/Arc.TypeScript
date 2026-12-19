// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import { describe, it, should } from 'vitest';
import { ArcServer } from '../../ArcServer.js';
import type { SwitchingOptions } from '../../switching/SwitchingOptions.js';

should();
const warning = 'Deprecated rehearsal override settings are ignored; declare overrides on the rehearsal instead';
const cases: readonly [string, SwitchingOptions, string[]][] = [
    ['a widening override permission', { overridePermission: 'widen' }, [warning]],
    ['override roles', { overrideRoles: ['Reader'] }, [warning]],
    ['both', { overridePermission: 'narrow', overrideRoles: 'Reader, Tester' }, [warning]],
    ['an override permission that cannot be read', { overridePermission: 'everything' },
        [warning, 'The deprecated rehearsal override permission \'everything\' cannot be read and is ignored']],
    ['the none override permission and blank override roles', { overridePermission: 'None', overrideRoles: ' , ' }, []],
    ['rehearsal roles alone', { rehearsalRoles: 'Tester' }, []]
];

for (const [name, switching, expected] of cases) {
    describe(`when starting with ${name}`, () => {
        it('should report as the deprecated settings say, once', async () => {
            const reported: string[] = [];
            const server = new ArcServer({ switching, logger: error => reported.push((error as Error).message) });
            await server.dispose();
            reported.filter(message => message.includes('rehearsal override')).should.deep.equal(expected);
        });
    });
}
