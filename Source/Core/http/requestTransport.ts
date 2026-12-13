// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import type { ForwardedIdentityHop } from '../authentication/forwardedIdentity/hop/ForwardedIdentityHop.js';
import { ForwardedIdentityHopAdmission } from '../authentication/forwardedIdentity/hop/ForwardedIdentityHopAdmission.js';
import type { NativeRequestContext } from './NativeRequestContext.js';

/** @internal What the host observed about a request's transport, and how its forwarding peer is admitted. */
export interface RequestTransport {
    readonly native?: NativeRequestContext;
    /** The admission of the immediate peer, decided once per request. */
    readonly hop: () => ForwardedIdentityHopAdmission;
    /** Report a refused peer, rate limited. */
    readonly reportHop: () => void;
}

const transports = new WeakMap<Request, RequestTransport>();

/** @internal Bind the trusted native context of a request before it is authenticated. */
export function bindRequestTransport(request: Request, native: NativeRequestContext | undefined,
    hop: Pick<ForwardedIdentityHop, 'admit' | 'report'> | undefined): void {
    let admission: ForwardedIdentityHopAdmission | undefined;
    const admit = (): ForwardedIdentityHopAdmission => admission ??= hop?.admit(native) ?? ForwardedIdentityHopAdmission.NotRequired;
    transports.set(request, { native, hop: admit, reportHop: () => hop?.report(admit(), native) });
}

/** @internal The transport bound to a request, if the server bound one. */
export function requestTransportOf(request: Request): RequestTransport | undefined {
    return transports.get(request);
}

/** @internal The admission of a request's forwarding peer; a request no server bound needs none. */
export function forwardingHopOf(request: Request): ForwardedIdentityHopAdmission {
    return transports.get(request)?.hop() ?? ForwardedIdentityHopAdmission.NotRequired;
}
