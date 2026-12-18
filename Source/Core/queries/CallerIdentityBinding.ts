// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import type { CallerIdentityPart } from './CallerIdentityPart.js';

/** A query parameter Arc fills from the authenticated caller; a request can never supply it. */
export interface CallerIdentityBinding {
    readonly name: string;
    readonly part: CallerIdentityPart;
}
