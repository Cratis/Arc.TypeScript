// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import type { ForwardedIdentityV2Rejection } from './ForwardedIdentityV2Rejection.js';

/** @internal Carries a fixed reason between the stages of verification; never leaves the verifier. */
export class ForwardedIdentityV2Rejected extends Error {
    constructor(readonly reason: ForwardedIdentityV2Rejection) {
        super('Forwarded identity verification refused.');
    }
}

/** @internal Refuse with a fixed reason. */
export function rejectV2(reason: ForwardedIdentityV2Rejection): never {
    throw new ForwardedIdentityV2Rejected(reason);
}
