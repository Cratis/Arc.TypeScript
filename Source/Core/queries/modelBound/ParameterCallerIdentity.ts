// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import type { CallerIdentityPart } from '../CallerIdentityPart.js';

/** Query parameter Arc fills from the authenticated caller. It is never a wire argument or a service. */
export interface ParameterCallerIdentity {
    readonly kind: 'callerIdentity';
    readonly name: string;
    readonly part: CallerIdentityPart;
}
