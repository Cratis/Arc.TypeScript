// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.

/** The claims a caller built from a verified v2 envelope carries besides those of its client principal. */
export const ForwardedIdentityV2Claims = Object.freeze({
    /** The persisted person the person directory linked the verified account to. A forwarded client principal never sets it. */
    person: 'urn:cratis:arc:identity:person'
});
