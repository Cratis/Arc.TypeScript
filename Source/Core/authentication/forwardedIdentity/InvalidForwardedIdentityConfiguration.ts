// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.

/** The forwarded identity configuration is enabled but not valid. The message never contains a secret. */
export class InvalidForwardedIdentityConfiguration extends Error {
    constructor(reason: string) {
        super(`Invalid forwarded identity configuration: ${reason}`);
        this.name = 'InvalidForwardedIdentityConfiguration';
    }
}
