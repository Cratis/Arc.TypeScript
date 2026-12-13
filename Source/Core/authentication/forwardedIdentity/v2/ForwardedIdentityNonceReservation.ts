// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.

/** The outcome of an atomic nonce reservation. */
export enum ForwardedIdentityNonceReservation {
    /** A new reservation was recorded; the request may run. */
    Reserved = 'reserved',
    /** The nonce is already reserved; the request is a replay. */
    Replayed = 'replayed',
    /** The store cannot reserve safely, for example when it is full or unreachable; the request is refused. */
    Unavailable = 'unavailable'
}
