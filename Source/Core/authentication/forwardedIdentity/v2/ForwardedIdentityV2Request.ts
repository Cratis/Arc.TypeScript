// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.

/** @internal One header occurrence exactly as the host received it. */
export interface ForwardedIdentityV2Header {
    readonly name: string;
    readonly value: string;
}

/** @internal An immutable snapshot of what the host observed; never log its values. */
export interface ForwardedIdentityV2Request {
    /** The method token, never case converted. */
    readonly method: string;
    /** The raw origin-form request target, including the query. */
    readonly rawTarget: string;
    /** The signature, the covered headers and `Authorization`, every occurrence, in the order received. */
    readonly headers: readonly ForwardedIdentityV2Header[];
    /** Whether the nonce must be reserved before the request runs. */
    readonly replaySensitive: boolean;
    /** Whether the host admitted the immediate peer's client certificate. */
    readonly authenticatedHop: boolean;
}
