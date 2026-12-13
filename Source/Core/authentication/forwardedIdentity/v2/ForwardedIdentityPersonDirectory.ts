// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.

/** The verified account of a person: the exact realm issuer and the lowercase UUID subject, never normalized. */
export interface ForwardedIdentityAccountKey {
    readonly issuer: string;
    readonly subject: string;
}

/**
 * Finds the persisted person a verified account is linked to, by its account key and never by a claims projection, as Arc on
 * .NET's `ICallerPersonDirectory` does. A direct browser session under v2 builds a caller only for a linked account.
 * @returns The persisted person's id, or undefined when the account is not linked to one. Throwing refuses the caller.
 */
export type ForwardedIdentityPersonDirectory = (account: ForwardedIdentityAccountKey) => string | undefined | Promise<string | undefined>;
