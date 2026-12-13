// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import type { Identity } from '@cratis/chronicle/identity';
import { identityOf } from '../runChronicleCommand.js';

describe('when getting the identity of an on-behalf session', () => {
    let identity: Identity;
    beforeEach(() => {
        identity = identityOf({ id: 'user-id', name: 'User', roles: [], isAuthenticated: true,
            actor: { id: 'support-person-id', name: 'support@cratis.io', roles: ['support'], isAuthenticated: true } });
    });
    it('should record the actor as the cause', () => [identity.subject, identity.name].should.deep.equal(['support-person-id', 'support@cratis.io']));
    it('should record the represented user on whose behalf it acted', () =>
        [identity.onBehalfOf?.subject, identity.onBehalfOf?.name].should.deep.equal(['user-id', 'User']));
});
