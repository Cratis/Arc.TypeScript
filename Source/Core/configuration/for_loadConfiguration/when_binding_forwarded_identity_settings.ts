// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import { loadConfiguration } from '../loadConfiguration.js';
import type { CratisConfiguration } from '../loadConfiguration.js';

describe('when binding forwarded identity settings using .NET configuration paths', () => {
    let settings: CratisConfiguration;
    beforeEach(() => {
        settings = loadConfiguration('/nonexistent/appsettings.json', {
            Cratis__Arc__ForwardedIdentity__Enabled: 'true',
            Cratis__Arc__ForwardedIdentity__Audience: 'my-app',
            Cratis__Arc__ForwardedIdentity__Keys__1__KeyId: 'k2',
            Cratis__Arc__ForwardedIdentity__Keys__1__SecretBase64: 'second',
            Cratis__Arc__ForwardedIdentity__Keys__0__KeyId: 'k1',
            Cratis__Arc__ForwardedIdentity__Keys__0__SecretBase64: 'first'
        });
    });
    it('should bind the keys in index order', () => settings.Cratis!.Arc!.forwardedIdentity!.should.deep.equal({
        enabled: true, audience: 'my-app', keys: [{ keyId: 'k1', secretBase64: 'first' }, { keyId: 'k2', secretBase64: 'second' }] }));
});
