// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
/** A command cannot resolve a required read model by its own key. */
export class ReadModelForCommandError extends Error {
    constructor(message: string, readonly reasonDetail: 'Arc.TargetKeyMissing' | 'Arc.TargetMissing' = 'Arc.TargetMissing') { super(message); }
}
