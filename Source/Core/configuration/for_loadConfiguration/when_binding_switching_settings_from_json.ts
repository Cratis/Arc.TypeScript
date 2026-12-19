// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import { should } from 'vitest';
import { deprecatedSwitchingSettingsReports } from '../../switching/deprecatedSwitchingSettings.js';
import { loadConfiguration } from '../loadConfiguration.js';

should();
describe('when binding switching settings from a JSON file', () => {
    it('should refuse rehearsal roles given as an empty object', () =>
        (() => loadConfiguration(new URL('./given/switching/empty_rehearsal_roles.json', import.meta.url), {})).should.throw(/rehearsalRoles/i));

    describe('with an override permission that is not a string', () => {
        let reports: string[];
        beforeEach(() => {
            const switching = loadConfiguration(new URL('./given/switching/numeric_override_permission.json', import.meta.url), {}).Cratis!.Arc!.switching;
            reports = deprecatedSwitchingSettingsReports(switching);
        });
        it('should report it as unreadable instead of failing', () =>
            reports.should.include('The deprecated rehearsal override permission cannot be read and is ignored'));
        it('should not repeat the value', () => reports.join('\n').should.not.contain('5'));
    });
});
