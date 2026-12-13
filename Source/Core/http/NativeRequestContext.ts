// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import type { X509Certificate } from 'node:crypto';
import type { Principal } from '../identity/Principal.js';
/** Server-side adapter metadata, never constructed from HTTP headers or a browser Request. */
export interface NativeRequestContext {
    readonly secure?: boolean;
    /** Remote peer address read from the host socket, never from forwarding headers by default. */
    readonly remoteAddress?: string;
    /** Verified authority from trusted host configuration, NOT the request Host header. */
    readonly authority?: string;
    /** Result of host authentication; only consumed with nativePrincipal enabled. */
    readonly principal?: Principal;
    /**
     * The client certificate the immediate TLS peer presented, read from the host socket, never from a header: `null` when
     * the connection presented none or is not TLS, undefined when the host cannot read its transport.
     */
    readonly clientCertificate?: X509Certificate | null;
    /** Every header occurrence exactly as the host received it, alternating names and values, like Node's `rawHeaders`. */
    readonly rawHeaders?: readonly string[];
    /** The request target exactly as the host received it, including any path base and the query. */
    readonly rawTarget?: string;
}
