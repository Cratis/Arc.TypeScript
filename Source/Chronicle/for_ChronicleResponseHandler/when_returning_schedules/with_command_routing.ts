// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import { CommandContextValues, command, key } from '@cratis/arc.core';
import { field } from '@cratis/fundamentals';
import { given } from '../../given.js';
import { ChronicleArtifacts } from '../../ChronicleArtifacts.js';
import { ChronicleResponseHandler } from '../../ChronicleResponseHandler.js';
import { eventSourceType, eventStreamId, eventStreamType, eventSubject, eventsWithSchedules } from '../../index.js';
import { context } from '../given/a_registered_command.js';
import { a_command_that_schedules, due, TrialExpired, TrialGranted } from '../given/a_command_that_schedules.js';

@command()
@eventSourceType('Accounts')
@eventStreamType('Trials')
@eventStreamId('default-stream')
@eventSubject('default-subject')
class GrantRoutedTrial {
    @field(String) @key() id = '';
    getEventStreamId() { return `trial:${this.id}`; }
    getSubject() { return `customer:${this.id}`; }
    handle() {
        return eventsWithSchedules([new TrialGranted(14)], [
            { key: 'expiry', due, eventSourceId: this.id, event: new TrialExpired('later') },
            { key: 'promotion-expiry', due, eventSourceId: this.id, event: new TrialExpired('later'), eventStreamType: 'Promotions' },
            { key: 'other-expiry', due, eventSourceId: 'other-account', event: new TrialExpired('later'),
                eventSourceType: 'OtherAccounts', eventStreamType: 'OtherTrials', eventStreamId: 'other-stream', subject: 'other-subject' }
        ]);
    }
}

for (const path of ['a unit of work', 'a direct append'] as const) {
    describe(`when returning schedules through ${path}`, given(a_command_that_schedules, setup => {
        it('should inherit the command routing except where the schedule overrides it', async () => {
            const id = 'vessel-1';
            if (path === 'a unit of work') {
                const app = await setup.build(GrantRoutedTrial);
                try {
                    const result = await app.server.executeCommand('GrantRoutedTrial', { id }, context());
                    result.isSuccess.should.equal(true);
                } finally { await app.dispose(); }
            } else {
                const command = Object.assign(new GrantRoutedTrial(), { id });
                const handler = new ChronicleResponseHandler({ options: setup.options, artifacts: new ChronicleArtifacts(), getStore: setup.getEventStore });
                await handler.handle({ ...context(), command, key: id, values: new CommandContextValues() }, command.handle());
            }

            setup.appendManyWithSchedules.calledOnce.should.equal(true);
            const [, schedules] = setup.appendManyWithSchedules.firstCall.args;
            schedules.should.deep.equal([
                { key: 'expiry', due, eventSourceId: id, event: new TrialExpired('later'),
                    eventSourceType: 'Accounts', eventStreamType: 'Trials', eventStreamId: 'trial:vessel-1', subject: 'customer:vessel-1' },
                { key: 'promotion-expiry', due, eventSourceId: id, event: new TrialExpired('later'),
                    eventSourceType: 'Accounts', eventStreamType: 'Promotions', eventStreamId: 'trial:vessel-1', subject: 'customer:vessel-1' },
                { key: 'other-expiry', due, eventSourceId: 'other-account', event: new TrialExpired('later'),
                    eventSourceType: 'OtherAccounts', eventStreamType: 'OtherTrials', eventStreamId: 'other-stream', subject: 'other-subject' }
            ]);
        });
    }));
}
