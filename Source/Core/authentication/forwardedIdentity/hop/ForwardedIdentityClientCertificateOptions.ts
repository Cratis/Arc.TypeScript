// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.

/**
 * Admission of the immediate forwarding peer by its TLS client certificate. Bound from
 * `Cratis:Arc:ForwardedIdentity:ClientCertificate`. With `required`, forwarded identity headers are read only from a peer whose
 * certificate chains to one of the configured authorities and names an allowed DNS name. The host's TLS listener must request
 * client certificates (`requestCert: true`).
 */
export interface ForwardedIdentityClientCertificateOptions {
    /** Whether the immediate TLS peer must present an admitted client certificate. Required by forwarded identity v2. */
    readonly required?: boolean;
    /** The PEM bundle of the private authorities that issue the forwarding peer's certificate. System roots are never used. */
    readonly trustedCertificateAuthoritiesPath?: string;
    /** The DNS subject alternative names admitted for the forwarding peer. Wildcards and the common name are never matched. */
    readonly allowedDnsNames?: readonly string[];
    /** How often the authority bundle is reloaded, in seconds; at least 5. Defaults to 60. */
    readonly reloadIntervalSeconds?: number;
}
