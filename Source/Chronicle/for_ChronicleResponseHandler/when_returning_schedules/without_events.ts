// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import { given } from '../../given.js';
import { context } from '../given/a_registered_command.js';
import { a_command_that_schedules } from '../given/a_command_that_schedules.js';

describe('when returning a schedule without events', given(a_command_that_schedules, setup => {
    it('should fail and append nothing', async () => {
        const app = await setup.build();
        try {
            const result = await app.server.executeCommand('ScheduleOnly', { id: 'vessel-1' }, context());
            result.isSuccess.should.equal(false);
            setup.appendManyWithSchedules.called.should.equal(false);
            setup.appendMany.called.should.equal(false);
        } finally { await app.dispose(); }
    });
}));
