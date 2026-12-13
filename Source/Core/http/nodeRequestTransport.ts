// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import type { IncomingMessage } from 'node:http';
import { TLSSocket } from 'node:tls';
import type { NativeRequestContext } from './NativeRequestContext.js';

/**
 * Read what forwarded identity needs from a Node request's own socket: the TLS client certificate, every header occurrence
 * and the raw request target. A host adapter merges it into the native context it gives Arc.
 * @param request The request as Node received it.
 * @param rawTarget The target as received, when the host framework rewrites `request.url` (Express keeps it in `originalUrl`).
 */
export function nodeRequestTransport(request: IncomingMessage, rawTarget?: string):
    Pick<NativeRequestContext, 'clientCertificate' | 'rawHeaders' | 'rawTarget'> {
    const socket = request.socket;
    return {
        clientCertificate: socket instanceof TLSSocket ? socket.getPeerX509Certificate() ?? null : null,
        rawHeaders: request.rawHeaders,
        rawTarget: rawTarget ?? request.url
    };
}
