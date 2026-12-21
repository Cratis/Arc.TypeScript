// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import { should } from 'vitest';
import { deprecatedSwitchingSettingsReports } from '../../switching/deprecatedSwitchingSettings.js';
import { loadConfiguration } from '../loadConfiguration.js';

should();
const reportsFor = (file: string): string[] =>
    deprecatedSwitchingSettingsReports(loadConfiguration(new URL(`./given/switching/${file}`, import.meta.url), {}).Cratis!.Arc!.switching);
const unreadablePermission = 'The deprecated rehearsal override permission cannot be read and is ignored';
const unreadableRoles = 'The deprecated rehearsal override roles cannot be read and are ignored';

describe('when binding switching settings from a JSON file', () => {
    it('should refuse rehearsal roles given as an empty object', () =>
        (() => loadConfiguration(new URL('./given/switching/empty_rehearsal_roles.json', import.meta.url), {})).should.throw(/rehearsalRoles/i));
});

// The override settings grant nothing: a value of the wrong type starts the application and is reported, never read as valid.
const inert: readonly [string, string, string][] = [
    ['an override permission that is a number', 'numeric_override_permission.json', unreadablePermission],
    ['an override permission that is an object', 'object_override_permission.json', unreadablePermission],
    ['an override permission that is a list', 'list_override_permission.json', unreadablePermission],
    ['override roles given as an empty object', 'empty_override_roles.json', unreadableRoles]
];
for (const [name, file, report] of inert) {
    describe(`when binding ${name} from a JSON file`, () => {
        let reports: string[];
        beforeEach(() => { reports = reportsFor(file); });
        it('should report it as unreadable instead of failing', () => reports.should.include(report));
        it('should not repeat the value', () => reports.join('\n').should.not.match(/5|invalid|None/));
    });
}
