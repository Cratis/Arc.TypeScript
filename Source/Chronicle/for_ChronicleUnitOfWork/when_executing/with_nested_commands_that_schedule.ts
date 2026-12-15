// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import { field } from '@cratis/fundamentals';
import { given } from '../../given.js';
import { ArcApplication, command, commandContext, inject, key } from '@cratis/arc.core';
import type { CommandContext } from '@cratis/arc.core';
import { context } from '../../for_ChronicleResponseHandler/given/a_registered_command.js';
import { a_command_that_schedules, TrialGranted } from '../../for_ChronicleResponseHandler/given/a_command_that_schedules.js';

let application: ArcApplication;
@command() class GrantInside {
    @field(String) @key() id = '';
    @inject(commandContext())
    async handle(execution: CommandContext) {
        await application.server.executeCommand('GrantTrial', { id: this.id }, execution);
        return new TrialGranted(1);
    }
}

describe('when a nested command schedules an event', given(a_command_that_schedules, setup => {
    it('should commit the schedule with the events of the whole chain in one append', async () => {
        application = await setup.build(GrantInside);
        try {
            const result = await application.server.executeCommand('GrantInside', { id: 'vessel-1' }, context());
            if (!result.isSuccess) throw new Error(JSON.stringify([result.exceptionMessages, result.validationResults]));
            setup.appendManyWithSchedules.calledOnce.should.equal(true);
            setup.appendMany.called.should.equal(false);
            const [entries, schedules] = setup.appendManyWithSchedules.firstCall.args;
            entries.should.have.lengthOf(2);
            schedules.should.have.lengthOf(1);
        } finally { await application.dispose(); }
    });
}));
