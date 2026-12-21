// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import { ArcServer } from '../../../ArcServer.js';
import type { ArcOptions } from '../../../ArcOptions.js';
import type { ExecutionContext } from '../../../execution/ExecutionContext.js';
import type { Principal } from '../../../identity/Principal.js';
import { runArc } from '../../../http/runArc.js';
import { portOf } from '../../../http/for_runArc/given/a_node_host.js';
import { argument } from '../../modelBound/argument.js';
import { callerIdentity } from '../../modelBound/callerIdentity.js';
import { compileQueries } from '../../modelBound/compileQueries.js';
import { authorize } from '../../../authorization/authorize.js';
import { query } from '../../modelBound/query.js';
import { queryOptions } from '../../modelBound/queryOptions.js';
import { readModel } from '../../modelBound/readModel.js';
import type { QueryOptions } from '../../QueryOptions.js';
import { CurrentValueSubject } from '../../observable/CurrentValueSubject.js';
import type { ObservableSource } from '../../observable/ObservableSource.js';
import type { ObservableQueryDefinition } from '../../observable/ObservableQueryDefinition.js';
import type { QueryDefinition } from '../../QueryDefinition.js';
import type { z } from 'zod';

export interface Invocation { userId: string; userName: string; filter?: string; paged: boolean }

/** Every invocation of the handlers below; a refused caller must leave it empty. */
export const invocations: Invocation[] = [];

@readModel()
export class Mine {
    @query(argument('filter', String, { optional: true }), callerIdentity('userId', 'id'), callerIdentity('userName', 'userName'), queryOptions())
    static current(filter: string | undefined, userId: string, userName: string, options: QueryOptions): Invocation {
        const invocation = { userId, userName, filter, paged: !!options.paging };
        invocations.push(invocation);
        return invocation;
    }

    @query()
    static plain(): Invocation {
        const invocation = { userId: '', userName: '', paged: false };
        invocations.push(invocation);
        return invocation;
    }

    @query({ observable: true }, argument('filter', String, { optional: true }), callerIdentity('userId', 'id'), callerIdentity('userName', 'userName'))
    static live(filter: string | undefined, userId: string, userName: string): ObservableSource<Invocation> {
        const invocation = { userId, userName, filter, paged: false };
        invocations.push(invocation);
        return CurrentValueSubject.of(invocation);
    }

    @query({ observable: true })
    static plainLive(): ObservableSource<Invocation> {
        const invocation = { userId: '', userName: '', paged: false };
        invocations.push(invocation);
        return CurrentValueSubject.of(invocation);
    }
}

/** The same identity under a snake_case name: the wire spelling is camelCase. */
@readModel()
export class Snake {
    @query(callerIdentity('caller_id', 'id'))
    static snakeCurrent(callerId: string): Invocation {
        const invocation = { userId: callerId, userName: '', paged: false };
        invocations.push(invocation);
        return invocation;
    }

    @query({ observable: true }, callerIdentity('caller_id', 'id'))
    static snakeLive(callerId: string): ObservableSource<Invocation> {
        const invocation = { userId: callerId, userName: '', paged: false };
        invocations.push(invocation);
        return CurrentValueSubject.of(invocation);
    }
}

/** Protected twins: one reads the caller's identity, the other does not. */
@readModel()
export class Secured {
    @authorize()
    @query(callerIdentity('userId', 'id'))
    static marked(userId: string): Invocation {
        const invocation = { userId, userName: '', paged: false };
        invocations.push(invocation);
        return invocation;
    }

    @authorize()
    @query()
    static unmarked(): Invocation {
        const invocation = { userId: '', userName: '', paged: false };
        invocations.push(invocation);
        return invocation;
    }
}

/** The principals a caller can present, keyed by the cookie the native host maps them from. */
export const principals: Record<string, Principal | undefined> = {
    alice: { id: 'principal-id', name: 'Alice Name', isAuthenticated: true, roles: [],
        claimValues: { sub: ['sub-alice'], preferred_username: ['alice@example.com'] } },
    nameOnly: { id: 'principal-id', name: 'Bob Name', isAuthenticated: true, roles: [], claimValues: { sub: ['sub-bob'] } },
    spaced: { id: 'principal-id', name: ' Spaced Name ', isAuthenticated: true, roles: [],
        claimValues: { sub: [' sub-spaced '], preferred_username: [' spaced@example.com '] } },
    padded: { id: 'principal-id', name: 'Pat', isAuthenticated: true, roles: [],
        claimValues: { sub: ['  sub-pat  '], preferred_username: ['  pat@example.com  '] } },
    blankSubject: { id: 'principal-id', name: 'Blank', isAuthenticated: true, roles: [], claimValues: { sub: ['   '] } },
    noSubject: { id: 'principal-id', name: 'NoSub', isAuthenticated: true, roles: [], claimValues: {} },
    blankNames: { id: 'principal-id', name: '  ', isAuthenticated: true, roles: [],
        claimValues: { sub: ['sub-blank'], preferred_username: ['  '] } },
    anonymous: undefined
};

export const refusedCallers = ['blankSubject', 'noSubject', 'blankNames', 'anonymous'] as const;

export function split(definitions: ReturnType<typeof compileQueries>): Pick<ArcOptions, 'queries' | 'observableQueries'> {
    return {
        queries: definitions.filter(item => !item.observable).map(item => item.definition as QueryDefinition<z.ZodType, unknown>),
        observableQueries: definitions.filter(item => item.observable).map(item => item.definition as ObservableQueryDefinition<z.ZodType, unknown>)
    };
}

function merged(): Pick<ArcOptions, 'queries' | 'observableQueries'> {
    const parts = [Mine, Snake, Secured].map(type => split(compileQueries(type, 'Samples')));
    return { queries: parts.flatMap(part => part.queries ?? []), observableQueries: parts.flatMap(part => part.observableQueries ?? []) };
}

export function callerServer(extra: ArcOptions = {}): ArcServer {
    invocations.length = 0;
    return new ArcServer({ nativePrincipal: true, query: { keepAliveIntervalMs: 0, singleRequestSubscribe: true },
        ...merged(), ...extra } as ArcOptions);
}

export function contextFor(who: keyof typeof principals): ExecutionContext {
    const controller = new AbortController();
    const principal = principals[who];
    return { correlationId: 'spec', principal, tenantId: principal ? 'first' : undefined, signal: controller.signal, allowedSeverity: 1 } as ExecutionContext;
}

export async function callerHost(extra: ArcOptions = {}) {
    const arc = callerServer(extra);
    const host = await runArc(arc, { port: 0, native: request => {
        const who = /session=(\w+)/.exec(request.headers.cookie ?? '')?.[1] as keyof typeof principals | undefined;
        const principal = who ? principals[who] : undefined;
        return principal ? { principal } : {};
    } });
    const port = portOf(host.server);
    const route = (name: string): string => arc.queries.find(item => item.name === name)!.route;
    return { arc, host, port, origin: `http://127.0.0.1:${port}`, route, close: () => host.shutdown() };
}

export const as = (who: string): Record<string, string> => ({ cookie: `session=${who}` });
