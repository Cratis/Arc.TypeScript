// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import type { NativeRequestContext } from '../../../http/NativeRequestContext.js';
import { InvalidForwardedIdentityConfiguration } from '../InvalidForwardedIdentityConfiguration.js';
import { nodeBuiltins } from '../nodeBuiltins.js';
import type { ForwardedIdentityClientCertificateOptions } from './ForwardedIdentityClientCertificateOptions.js';
import { ForwardedIdentityClientCertificateTrust, isClientCertificateAdmissionConfigured, reloadIntervalOf } from './ForwardedIdentityClientCertificateTrust.js';
import { ForwardedIdentityHopAdmission } from './ForwardedIdentityHopAdmission.js';

const warningInterval = 60_000;

/**
 * @internal Admits the immediate forwarding peer by its TLS client certificate, read from the host's socket and never from a
 * header. Every reader of forwarded identity asks it before reading a forwarded header.
 */
export class ForwardedIdentityHop {
    readonly #warnings = new Map<ForwardedIdentityHopAdmission, { last: number; suppressed: number }>();
    readonly #trust?: ForwardedIdentityClientCertificateTrust;

    constructor(readonly options: ForwardedIdentityClientCertificateOptions | undefined, private readonly log: (message: string) => void = () => undefined,
        trust?: ForwardedIdentityClientCertificateTrust, private readonly now: () => number = Date.now) {
        const path = options?.trustedCertificateAuthoritiesPath;
        this.#trust = trust ?? (options?.required === true && typeof path === 'string' && path.trim() ? ForwardedIdentityClientCertificateTrust.for(path, log) : undefined);
    }

    /** Whether forwarded identity is read only from an admitted peer. */
    get required(): boolean { return this.options?.required === true; }

    /**
     * Fail when required admission cannot work: no bundle, no allow list, a wildcard, a short interval, a runtime without
     * Node.js built-in modules, or a bundle without authorities.
     * @throws {@link InvalidForwardedIdentityConfiguration}
     */
    validate(): void {
        if (!this.required) return;
        if (!isClientCertificateAdmissionConfigured(this.options!))
            throw new InvalidForwardedIdentityConfiguration('client certificate admission needs an authority bundle, DNS names without wildcards and a reload interval of at least 5 seconds');
        if (!nodeBuiltins())
            throw new InvalidForwardedIdentityConfiguration('client certificate admission needs a runtime with Node.js built-in modules');
        if (!this.#trust!.load(reloadIntervalOf(this.options!)))
            throw new InvalidForwardedIdentityConfiguration('the client certificate authority bundle is unavailable or invalid');
    }

    /** Admit the peer of a request from what the host read off its socket. */
    admit(native: NativeRequestContext | undefined): ForwardedIdentityHopAdmission {
        if (!this.required) return ForwardedIdentityHopAdmission.NotRequired;
        const certificate = native?.clientCertificate;
        if (certificate === undefined) return ForwardedIdentityHopAdmission.NoTransportCertificate;
        if (certificate === null) return ForwardedIdentityHopAdmission.NoClientCertificate;
        try { return this.#trust!.admit(certificate, this.options!); }
        catch { return ForwardedIdentityHopAdmission.UntrustedCertificate; }
    }

    /** Warn about a refused peer at most once per reason per minute, never with a header value. */
    report(admission: ForwardedIdentityHopAdmission, native: NativeRequestContext | undefined): void {
        if (admission === ForwardedIdentityHopAdmission.NotRequired || admission === ForwardedIdentityHopAdmission.Authenticated) return;
        const now = this.now();
        const previous = this.#warnings.get(admission);
        if (previous && now - previous.last < warningInterval) {
            previous.suppressed++;
            return;
        }
        const certificate = native?.clientCertificate ?? undefined;
        try {
            this.log(`Forwarded identity from a peer that was not admitted was ignored: ${admission} (certificate SHA-256 ${certificate?.fingerprint256 ?? 'none'}, ` +
                `subject ${certificate?.subject.replaceAll('\n', ', ') ?? 'none'}, ${previous?.suppressed ?? 0} suppressed)`);
        } catch { /* A failing logger never changes admission. */ }
        this.#warnings.set(admission, { last: now, suppressed: 0 });
    }
}
