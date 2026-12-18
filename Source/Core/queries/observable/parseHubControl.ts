// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import { BadRequest } from '../../http/BadRequest.js';
import { SubscriptionRevisions } from './SubscriptionRevisions.js';

export function parseHubRevision(message: Record<string, unknown>): number | undefined {
    if (!Object.hasOwn(message, 'revision')) return undefined;
    if (!SubscriptionRevisions.valid(message.revision)) throw new BadRequest();
    return message.revision;
}

export function parseHubQueryId(value: unknown): string {
    if (typeof value !== 'string' || value.length < 1 || value.length > 256 || !/^[A-Za-z0-9_-]+$/.test(value))
        throw new BadRequest();
    return value;
}
