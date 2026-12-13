// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import type { X509Certificate } from 'node:crypto';
import { nodeBuiltins, type NodeBuiltins } from '../nodeBuiltins.js';
import { meetsCertificateConstraints } from './certificateConstraints.js';
import type { ForwardedIdentityClientCertificateOptions } from './ForwardedIdentityClientCertificateOptions.js';
import { ForwardedIdentityHopAdmission } from './ForwardedIdentityHopAdmission.js';

const maximumBundleBytes = 1024 * 1024;
const maximumChainLength = 8;
const maximumCachedChains = 64;
const clientAuthentication = '1.3.6.1.5.5.7.3.2';
const anyExtendedKeyUsage = '2.5.29.37.0';
const stores = new Map<string, ForwardedIdentityClientCertificateTrust>();

const validFrom = (certificate: X509Certificate): number => Date.parse(certificate.validFrom);
const validTo = (certificate: X509Certificate): number => Date.parse(certificate.validTo);
const allowsClientAuthentication = (certificate: X509Certificate): boolean =>
    certificate.keyUsage === undefined || certificate.keyUsage.includes(clientAuthentication) || certificate.keyUsage.includes(anyExtendedKeyUsage);

/** @internal The reload interval in milliseconds; at least 5 seconds, 60 seconds by default. */
export const reloadIntervalOf = (options: ForwardedIdentityClientCertificateOptions): number =>
    Math.max(5, options.reloadIntervalSeconds ?? 60) * 1000;

/** @internal Whether required admission has a usable policy: a bundle path, an allow list without wildcards and a valid interval. */
export function isClientCertificateAdmissionConfigured(options: ForwardedIdentityClientCertificateOptions): boolean {
    const names = options.allowedDnsNames ?? [];
    return typeof options.trustedCertificateAuthoritiesPath === 'string' && options.trustedCertificateAuthoritiesPath.trim().length > 0 &&
        (options.reloadIntervalSeconds === undefined || (Number.isFinite(options.reloadIntervalSeconds) && options.reloadIntervalSeconds >= 5)) &&
        Array.isArray(names) && names.length > 0 && names.every(name => typeof name === 'string' && name.trim().length > 0 && !name.includes('*'));
}

function readBounded({ closeSync, fstatSync, openSync, readSync }: NodeBuiltins['fs'], path: string): Buffer {
    const descriptor = openSync(path, 'r');
    try {
        const size = fstatSync(descriptor).size;
        if (size > maximumBundleBytes) throw new Error('The authority bundle exceeds 1 MiB');
        const bytes = Buffer.alloc(size);
        let read = 0;
        while (read < size) {
            const count = readSync(descriptor, bytes, read, size - read, read);
            if (count === 0) throw new Error('The authority bundle shrank while reading');
            read += count;
        }
        if (readSync(descriptor, Buffer.alloc(1), 0, 1, size) !== 0) throw new Error('The authority bundle grew while reading');
        return bytes;
    } finally { closeSync(descriptor); }
}

function readAuthorities({ X509Certificate }: NodeBuiltins['crypto'], bytes: Buffer): X509Certificate[] {
    const blocks = bytes.toString('utf8').match(/-----BEGIN CERTIFICATE-----[\s\S]*?-----END CERTIFICATE-----/g) ?? [];
    const authorities = blocks.map(block => new X509Certificate(block));
    if (authorities.length === 0 || authorities.some(authority => !authority.ca)) throw new Error('The authority bundle holds no usable authorities');
    return authorities;
}

/**
 * @internal The last good private authority bundle of one path, reloaded at the configured interval, and a bounded cache
 * of chain results. A bundle that cannot be read or holds anything but authorities keeps the last good one.
 */
export class ForwardedIdentityClientCertificateTrust {
    #authorities: readonly X509Certificate[] = [];
    #hash?: string;
    #nextReload = 0;
    #generation = 0;
    readonly #chains = new Map<string, { readonly trusted: boolean; readonly expires: number }>();

    constructor(readonly path: string, private readonly now: () => number = Date.now,
        private readonly report: (message: string) => void = () => undefined) { }

    /** The trust of a path the process shares. */
    static for(path: string, report?: (message: string) => void): ForwardedIdentityClientCertificateTrust {
        let trust = stores.get(path);
        if (!trust) {
            trust = new ForwardedIdentityClientCertificateTrust(path, Date.now, report);
            stores.set(path, trust);
        }
        return trust;
    }

    /** How many times a changed bundle was loaded. */
    get generation(): number { return this.#generation; }

    /** Load the bundle now, for startup validation. @returns whether it holds at least one authority. */
    load(intervalMilliseconds: number): boolean {
        this.#reload(intervalMilliseconds);
        return this.#authorities.length > 0;
    }

    /** Admit a transport certificate against the private authorities and the DNS allow list. */
    admit(certificate: X509Certificate, options: ForwardedIdentityClientCertificateOptions): ForwardedIdentityHopAdmission {
        if (!isClientCertificateAdmissionConfigured(options)) return ForwardedIdentityHopAdmission.UntrustedCertificate;
        if (this.now() >= this.#nextReload) this.#reload(reloadIntervalOf(options));
        if (this.#authorities.length === 0 || !this.#isTrusted(certificate)) return ForwardedIdentityHopAdmission.UntrustedCertificate;
        return options.allowedDnsNames!.some(name => certificate.checkHost(name, { subject: 'never', wildcards: false, partialWildcards: false }) !== undefined)
            ? ForwardedIdentityHopAdmission.Authenticated
            : ForwardedIdentityHopAdmission.UnexpectedIdentity;
    }

    #reload(intervalMilliseconds: number): void {
        this.#nextReload = this.now() + Math.max(5000, intervalMilliseconds);
        let hash = 'unavailable';
        try {
            const builtins = nodeBuiltins();
            if (!builtins) throw new Error('The runtime offers no Node.js built-in modules');
            const bytes = readBounded(builtins.fs, this.path);
            hash = builtins.crypto.createHash('sha256').update(bytes).digest('hex').toUpperCase();
            if (hash === this.#hash) return;
            this.#authorities = readAuthorities(builtins.crypto, bytes);
            this.#hash = hash;
            this.#generation++;
            this.#chains.clear();
        } catch {
            this.report(`The forwarded identity client certificate authority bundle '${this.path}' (SHA-256 ${hash}) is unavailable or invalid; the last good bundle is kept`);
        }
    }

    #issuerOf(certificate: X509Certificate): X509Certificate | undefined {
        return this.#authorities.find(authority => certificate.checkIssued(authority) && certificate.verify(authority.publicKey));
    }

    #isTrusted(certificate: X509Certificate): boolean {
        const now = this.now();
        if (now < validFrom(certificate) || now > validTo(certificate)) return false;
        const key = `${certificate.fingerprint256}\n${this.#generation}`;
        const cached = this.#chains.get(key);
        if (cached && now < cached.expires) return cached.trusted;
        // Every authority in the bundle is a trust anchor; the chain ends at one that issued itself.
        const chain = [certificate];
        let trusted = false;
        for (let current = certificate; chain.length <= maximumChainLength;) {
            const issuer = this.#issuerOf(current);
            if (!issuer || now < validFrom(issuer) || now > validTo(issuer)) break;
            chain.push(issuer);
            if (issuer.checkIssued(issuer)) {
                trusted = chain.every(allowsClientAuthentication) && meetsCertificateConstraints(chain);
                break;
            }
            current = issuer;
        }
        if (this.#chains.size >= maximumCachedChains) this.#chains.delete(this.#chains.keys().next().value!);
        this.#chains.set(key, { trusted, expires: trusted ? Math.min(...chain.map(validTo)) : now + 5000 });
        return trusted;
    }
}
