// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import type { X509Certificate } from 'node:crypto';

/*
 * The X.509 constraints a platform chain builder enforces and Node's X509Certificate does not expose: critical extensions and
 * the path length of an authority. Read from the DER of the certificate (RFC 5280 4.1, 4.2). An authority without certificate
 * signing in its key usage never gets here: Node does not count it as an authority, so the bundle refuses it.
 */

const basicConstraints = '2.5.29.19';
// The critical extensions admission processes (basic constraints, key usage, extended key usage, subject alternative name);
// any other, name constraints and policies included, refuses the chain.
const processed = new Set([basicConstraints, '2.5.29.15', '2.5.29.37', '2.5.29.17']);

interface Element {
    readonly tag: number;
    readonly content: Buffer;
    readonly next: number;
}

interface Extension {
    readonly critical: boolean;
    readonly value: Buffer;
}

function element(der: Buffer, offset: number): Element {
    if (offset + 2 > der.length) throw new Error('truncated');
    const tag = der[offset]!;
    let length = der[offset + 1]!;
    let start = offset + 2;
    if (length & 0x80) {
        const count = length & 0x7f;
        if (count === 0 || count > 4 || start + count > der.length) throw new Error('invalid length');
        length = 0;
        for (let index = 0; index < count; index++) length = length * 256 + der[start + index]!;
        start += count;
    }
    if (start + length > der.length) throw new Error('truncated');
    return { tag, content: der.subarray(start, start + length), next: start + length };
}

function children(content: Buffer): Element[] {
    const items: Element[] = [];
    for (let offset = 0; offset < content.length;) {
        const item = element(content, offset);
        items.push(item);
        offset = item.next;
    }
    return items;
}

function objectIdentifier(content: Buffer): string {
    if (content.length === 0) throw new Error('empty identifier');
    const arcs = [Math.min(2, Math.floor(content[0]! / 40)), content[0]! - Math.min(2, Math.floor(content[0]! / 40)) * 40];
    let value = 0;
    for (const byte of content.subarray(1)) {
        value = value * 128 + (byte & 0x7f);
        if (!(byte & 0x80)) {
            arcs.push(value);
            value = 0;
        }
    }
    return arcs.join('.');
}

function extensionsOf(certificate: X509Certificate): Map<string, Extension> {
    const [tbs] = children(element(certificate.raw, 0).content);
    const extensions = new Map<string, Extension>();
    const wrapper = children(tbs!.content).find(item => item.tag === 0xa3);
    if (!wrapper) return extensions;
    for (const extension of children(element(wrapper.content, 0).content)) {
        const [identifier, ...rest] = children(extension.content);
        const critical = rest.length === 2 && rest[0]!.tag === 0x01 && rest[0]!.content[0] !== 0;
        const value = rest[rest.length - 1];
        if (identifier?.tag !== 0x06 || value?.tag !== 0x04) throw new Error('invalid extension');
        const id = objectIdentifier(identifier.content);
        // RFC 5280 4.2: a certificate must not include more than one instance of an extension.
        if (extensions.has(id)) throw new Error('repeated extension');
        extensions.set(id, { critical, value: value.content });
    }
    return extensions;
}

function pathLengthOf(extension: Extension | undefined): number | undefined {
    if (!extension) return undefined;
    const length = children(element(extension.value, 0).content).find(item => item.tag === 0x02);
    if (!length) return undefined;
    if (length.content.length === 0 || length.content.length > 4 || length.content[0]! & 0x80) throw new Error('invalid path length');
    return length.content.reduce((total, byte) => total * 256 + byte, 0);
}

/**
 * @internal Whether a chain, the leaf first and its trust anchor last, meets the constraints a platform chain builder enforces:
 * no unprocessed critical extension in any element, and no issuer above more authorities than its path length allows. A
 * certificate that cannot be read fails.
 */
export function meetsCertificateConstraints(chain: readonly X509Certificate[]): boolean {
    try {
        return chain.every((certificate, index) => {
            const extensions = extensionsOf(certificate);
            if ([...extensions].some(([id, extension]) => extension.critical && !processed.has(id))) return false;
            if (index === 0) return true;
            const pathLength = pathLengthOf(extensions.get(basicConstraints));
            // The authorities between the leaf and this issuer.
            return pathLength === undefined || pathLength >= index - 1;
        });
    } catch {
        return false;
    }
}
