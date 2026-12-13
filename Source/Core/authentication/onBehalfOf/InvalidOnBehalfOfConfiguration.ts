// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.

/** Thrown when enabled on-behalf options cannot verify anything; the message names the problem, never a key. */
export class InvalidOnBehalfOfConfiguration extends Error {
    constructor(problem: string) {
        super(`On-behalf forwarding is misconfigured: ${problem}`);
        this.name = 'InvalidOnBehalfOfConfiguration';
    }
}
