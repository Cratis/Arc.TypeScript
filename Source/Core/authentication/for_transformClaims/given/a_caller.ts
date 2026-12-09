// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import type { Principal } from '../../../identity/Principal.js';

export const request = new Request('http://localhost/');
export const caller: Principal = { id: 'ada', name: 'Ada', roles: ['Viewer'], isAuthenticated: true, claims: { tenant: 'north' } };
export const authenticated = { failed: false, principal: caller };
