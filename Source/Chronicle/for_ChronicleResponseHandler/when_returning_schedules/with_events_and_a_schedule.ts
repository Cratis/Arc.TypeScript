// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import { given } from '../../given.js';
import { context } from '../given/a_registered_command.js';
import { a_command_that_schedules, due } from '../given/a_command_that_schedules.js';

describe('when returning events with a schedule', given(a_command_that_schedules, setup => {
    it('should send the events and the schedules in one append, and nothing through the plain append', async () => {
        const app = await setup.build();
        try {
            const result = await app.server.executeCommand('GrantTrial', { id: 'vessel-1' }, context());
            result.isSuccess.should.equal(true);
            setup.appendManyWithSchedules.calledOnce.should.equal(true);
            setup.appendMany.called.should.equal(false);
            const [entries, schedules] = setup.appendManyWithSchedules.firstCall.args;
            entries.should.have.lengthOf(1);
            schedules.should.have.lengthOf(1);
            schedules[0].key.should.equal('trial:vessel-1');
            schedules[0].due.should.equal(due);
            schedules[0].eventSourceId.should.equal('vessel-1');
        } finally { await app.dispose(); }
    });
}));
