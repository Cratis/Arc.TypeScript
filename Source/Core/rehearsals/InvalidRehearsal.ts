// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.

/** A declared rehearsal has an invalid or reserved name, or its name is declared more than once. */
export class InvalidRehearsal extends Error {
    constructor(message: string) {
        super(message);
        this.name = 'InvalidRehearsal';
    }
}
