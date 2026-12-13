// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.

/** @internal How the immediate forwarding peer was admitted. */
export enum ForwardedIdentityHopAdmission {
    /** The host does not require admission. */
    NotRequired = 'not-required',
    /** The immediate TLS peer is admitted. */
    Authenticated = 'authenticated',
    /** The host cannot expose its TLS transport. */
    NoTransportCertificate = 'no-transport-certificate',
    /** The connection presented no client certificate. */
    NoClientCertificate = 'no-client-certificate',
    /** The certificate does not chain to the configured authorities, or is not valid now. */
    UntrustedCertificate = 'untrusted-certificate',
    /** The certificate names no allowed DNS name. */
    UnexpectedIdentity = 'unexpected-identity'
}
