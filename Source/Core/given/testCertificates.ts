// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import { generateKeyPairSync, randomBytes, sign, X509Certificate, type KeyObject } from 'node:crypto';

/*
 * Test-only X.509 certificates, generated per run with throwaway P-256 keys, so no certificate or key is committed and none
 * expires. A minimal DER writer, enough for the extensions client certificate admission reads.
 */

const tlv = (tag: number, content: Buffer): Buffer => {
    const length = content.length < 0x80 ? Buffer.from([content.length])
        : content.length < 0x100 ? Buffer.from([0x81, content.length]) : Buffer.from([0x82, content.length >> 8, content.length & 0xff]);
    return Buffer.concat([Buffer.from([tag]), length, content]);
};
const sequence = (...items: Buffer[]): Buffer => tlv(0x30, Buffer.concat(items));
const set = (...items: Buffer[]): Buffer => tlv(0x31, Buffer.concat(items));
const integer = (bytes: Buffer): Buffer => tlv(0x02, bytes[0]! & 0x80 ? Buffer.concat([Buffer.from([0]), bytes]) : bytes);
const octets = (bytes: Buffer): Buffer => tlv(0x04, bytes);
const bits = (bytes: Buffer, unused = 0): Buffer => tlv(0x03, Buffer.concat([Buffer.from([unused]), bytes]));
const explicit = (number: number, content: Buffer): Buffer => tlv(0xa0 | number, content);
function oid(text: string): Buffer {
    const [first, second, ...rest] = text.split('.').map(Number);
    const bytes = [first! * 40 + second!];
    for (const part of rest) {
        const encoded = [part & 0x7f];
        for (let value = part >> 7; value > 0; value >>= 7) encoded.unshift((value & 0x7f) | 0x80);
        bytes.push(...encoded);
    }
    return tlv(0x06, Buffer.from(bytes));
}
const time = (date: Date): Buffer => {
    const text = date.toISOString().replace(/[-:T]/g, '').slice(0, 14) + 'Z';
    return date.getUTCFullYear() < 2050 ? tlv(0x17, Buffer.from(text.slice(2), 'ascii')) : tlv(0x18, Buffer.from(text, 'ascii'));
};
const name = (commonName: string): Buffer => sequence(set(sequence(oid('2.5.4.3'), tlv(0x0c, Buffer.from(commonName, 'utf8')))));
const extension = (id: string, critical: boolean, value: Buffer): Buffer =>
    sequence(oid(id), ...critical ? [tlv(0x01, Buffer.from([0xff]))] : [], octets(value));
const ecdsaWithSha256 = sequence(oid('1.2.840.10045.4.3.2'));

/** A generated certificate with its private key. */
export interface TestCertificate {
    readonly certificate: X509Certificate;
    readonly pem: string;
    readonly privateKey: KeyObject;
    readonly privateKeyPem: string;
    readonly commonName: string;
}

/** What a generated certificate is. */
export interface CertificateRequest {
    readonly commonName: string;
    /** The authority that signs it; itself when absent. */
    readonly issuer?: TestCertificate;
    readonly authority?: boolean;
    readonly dnsNames?: readonly string[];
    /** Extended key usages; `clientAuth` by default for a leaf, none for an authority. */
    readonly extendedKeyUsages?: readonly ('clientAuth' | 'serverAuth')[];
    readonly notBefore?: Date;
    readonly notAfter?: Date;
    /** The path length of an authority: how many authorities may follow it towards a leaf. */
    readonly pathLength?: number;
    /** An extra critical extension, by object identifier, with an empty value. */
    readonly criticalExtension?: string;
}

const usages = { clientAuth: '1.3.6.1.5.5.7.3.2', serverAuth: '1.3.6.1.5.5.7.3.1' };

/** Generate a certificate, an authority or a leaf, signed by its issuer. */
export function testCertificate(request: CertificateRequest): TestCertificate {
    const { privateKey, publicKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' });
    const pathLength = request.pathLength === undefined ? [] : [integer(Buffer.from([request.pathLength]))];
    const extensions = [extension('2.5.29.19', true, request.authority ? sequence(tlv(0x01, Buffer.from([0xff])), ...pathLength) : sequence())];
    extensions.push(extension('2.5.29.15', true, request.authority ? bits(Buffer.from([0x06]), 1) : bits(Buffer.from([0x80]), 7)));
    if (request.criticalExtension) extensions.push(extension(request.criticalExtension, true, sequence()));
    const extended = request.extendedKeyUsages ?? (request.authority ? [] : ['clientAuth']);
    if (extended.length) extensions.push(extension('2.5.29.37', false, sequence(...extended.map(usage => oid(usages[usage])))));
    if (request.dnsNames?.length) extensions.push(extension('2.5.29.17', false, sequence(...request.dnsNames.map(dns => tlv(0x82, Buffer.from(dns, 'ascii'))))));
    const now = Date.now();
    const serial = randomBytes(16);
    // A positive serial with a nonzero first byte, so its DER INTEGER is minimal.
    serial[0] = (serial[0]! & 0x3f) | 0x40;
    const tbs = sequence(explicit(0, integer(Buffer.from([2]))), integer(serial), ecdsaWithSha256, name(request.issuer?.commonName ?? request.commonName),
        sequence(time(request.notBefore ?? new Date(now - 3_600_000)), time(request.notAfter ?? new Date(now + 365 * 86_400_000))),
        name(request.commonName), publicKey.export({ type: 'spki', format: 'der' }), explicit(3, sequence(...extensions)));
    const signature = sign('sha256', tbs, request.issuer?.privateKey ?? privateKey);
    const der = sequence(tbs, ecdsaWithSha256, bits(signature));
    const certificate = new X509Certificate(der);
    return { certificate, pem: certificate.toString(), privateKey, commonName: request.commonName,
        privateKeyPem: privateKey.export({ type: 'pkcs8', format: 'pem' }) as string };
}

/** A private authority, the forwarding proxy's client certificate it issued, and certificates that must not be admitted. */
export function forwardingCertificates() {
    const authority = testCertificate({ commonName: 'Arc test forwarding authority', authority: true });
    const otherAuthority = testCertificate({ commonName: 'Arc test other authority', authority: true });
    return {
        authority, otherAuthority,
        proxy: testCertificate({ commonName: 'proxy.test', issuer: authority, dnsNames: ['proxy.test'] }),
        stranger: testCertificate({ commonName: 'stranger.test', issuer: authority, dnsNames: ['stranger.test'] }),
        serverOnly: testCertificate({ commonName: 'proxy.test', issuer: authority, dnsNames: ['proxy.test'], extendedKeyUsages: ['serverAuth'] }),
        foreign: testCertificate({ commonName: 'proxy.test', issuer: otherAuthority, dnsNames: ['proxy.test'] }),
        wildcard: testCertificate({ commonName: 'wildcard', issuer: authority, dnsNames: ['*.test'] })
    };
}
