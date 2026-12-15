// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import { given } from '../../given.js';
import { context } from '../given/a_registered_command.js';
import { a_command_that_schedules } from '../given/a_command_that_schedules.js';

describe('when a schedule is refused', given(a_command_that_schedules, setup => {
    it('should reject the command and say why', async () => {
        setup.answer = { events: [], schedules: [], errors: ['SchedulesRefused', 'Scheduled append: invalid'], isSuccess: false };
        const app = await setup.build();
        try {
            const result = await app.server.executeCommand('GrantTrial', { id: 'vessel-1' }, context());
            result.isSuccess.should.equal(false);
            result.validationResults[0]?.reason.should.equal('schedulesRefused');
        } finally { await app.dispose(); }
    });
    it('should tell a key being delivered from a refusal, so a client may retry', async () => {
        setup.answer = { events: [], schedules: [], errors: ['SchedulesDelivering'], isSuccess: false };
        const app = await setup.build();
        try {
            const result = await app.server.executeCommand('GrantTrial', { id: 'vessel-1' }, context());
            result.isSuccess.should.equal(false);
            result.validationResults[0]?.reason.should.equal('schedulesDelivering');
        } finally { await app.dispose(); }
    });
}));
