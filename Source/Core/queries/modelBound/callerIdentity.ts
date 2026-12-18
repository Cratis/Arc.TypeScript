// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import type { CallerIdentityPart } from '../CallerIdentityPart.js';
import { assertCallerIdentity } from '../callerIdentity.js';
import type { ParameterCallerIdentity } from './ParameterCallerIdentity.js';

/**
 * Fill a string query parameter from the authenticated caller: `id` is the `sub` claim, `userName` is
 * `preferred_username` or the principal name. A request value under this name is silently dropped, and an
 * unidentified caller is unauthorized before the query runs.
 */
export function callerIdentity(name: string, part: CallerIdentityPart): ParameterCallerIdentity {
    assertCallerIdentity('callerIdentity', [{ name, part }], []);
    return { kind: 'callerIdentity', name, part };
}
