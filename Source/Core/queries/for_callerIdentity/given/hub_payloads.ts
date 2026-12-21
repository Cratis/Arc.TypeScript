// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.

export const queryName = 'Samples.Mine.live';

/** Requests an unidentified caller may send; none of them may turn the refusal into a bad request. */
export const payloads: { name: string; request: Record<string, unknown> }[] = [
    { name: 'a valid request', request: { queryName } },
    { name: 'a spoofed identity', request: { queryName, arguments: { userId: 'evil', USERNAME: 'evil' } } },
    { name: 'a malformed spoofed value', request: { queryName, arguments: { userId: 5 } } },
    { name: 'a malformed page', request: { queryName, page: -1 } },
    { name: 'malformed sorting', request: { queryName, sortBy: 5 } },
    { name: 'a malformed arguments object', request: { queryName, arguments: 'nope' } },
    { name: 'an unknown key', request: { queryName, nonsense: true } }
];

export const encode = (body: unknown): string => Buffer.from(JSON.stringify(body)).toString('base64url');
