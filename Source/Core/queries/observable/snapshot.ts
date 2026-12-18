// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import { BadRequest } from '../../http/BadRequest.js';
import type { ExecutionContext } from '../../execution/ExecutionContext.js';
import type { QueryResult } from '../QueryResult.js';
import { queryResult } from '../createQueryResult.js';
import { status } from '../../http/status.js';
import type { ObservableQuerySession } from './ObservableQuerySession.js';

const defaultWaitTimeoutSeconds = 30;
const notReadyHint = 'No result is available for this request yet. Repeat the request with the query-string parameter ' +
    "'waitForFirstResult=true' to wait for the first available result " +
    `('waitForFirstResultTimeout=<seconds>' overrides the ${defaultWaitTimeoutSeconds}-second default).`;

/** Only query routes consume these reserved parameters. Maximum wait bounds retained subscriptions. */
export function snapshotOptions(url: URL): { wait: boolean; timeoutMs: number } {
    const values = new Map<string, string>();
    for (const [name, value] of url.searchParams) {
        const key = name.toLowerCase();
        if (key !== 'waitforfirstresult' && key !== 'waitforfirstresulttimeout') continue;
        if (values.has(key)) throw new BadRequest();
        values.set(key, value);
    }
    const wait = values.get('waitforfirstresult')?.toLowerCase();
    if (wait !== undefined && wait !== 'true' && wait !== 'false') throw new BadRequest();
    const seconds = values.get('waitforfirstresulttimeout');
    const timeout = seconds === undefined ? defaultWaitTimeoutSeconds : Number(seconds);
    if (seconds !== undefined && (!/^(?:\d+)(?:\.\d+)?$/.test(seconds) || !Number.isFinite(timeout) || timeout <= 0 || timeout > 120))
        throw new BadRequest();
    return { wait: wait === 'true', timeoutMs: timeout * 1000 };
}

/** Resolve one snapshot, distinguishing expected protocol outcomes from caught failures. */
export async function snapshot(session: ObservableQuerySession, context: ExecutionContext, wait: boolean, timeoutMs: number,
    reserve: () => void = () => {}):
    Promise<{ result: QueryResult; code: number; protocol: boolean }> {
    if (session.rejection) return { result: session.rejection, code: status(session.rejection), protocol: false };
    const current = await session.current();
    if (current) return { result: current, code: status(current), protocol: false };
    if (!wait) {
        const result = queryResult(context, { isReady: false });
        result.notReadyHint = notReadyHint;
        return { result, code: 202, protocol: true };
    }
    reserve();
    const iterator = session.results();
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
        const first = await Promise.race([
            iterator.next().then(value => ({ kind: 'emission' as const, value })),
            new Promise<{ kind: 'timeout' }>(resolve => { timer = setTimeout(() => resolve({ kind: 'timeout' }), timeoutMs); })
        ]);
        if (first.kind === 'timeout') {
            await session.close();
            return { result: queryResult(context, {
                exceptionMessages: [`Timed out waiting ${timeoutMs / 1000} seconds for the first observable query result.`]
            }), code: 408, protocol: true };
        }
        if (first.value.done) return { result: queryResult(context, {
            exceptionMessages: ['Observable query completed before producing its first result.']
        }), code: 500, protocol: true };
        return { result: first.value.value, code: status(first.value.value), protocol: false };
    } finally {
        if (timer) clearTimeout(timer);
        try { await session.close(); }
        finally { await iterator.return(undefined); }
    }
}
