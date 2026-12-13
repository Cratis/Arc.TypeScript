// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { forwardingCertificates } from '../../../../../given/testCertificates.js';
import type { ForwardedIdentityClientCertificateOptions } from '../../ForwardedIdentityClientCertificateOptions.js';

/** The private authority in a bundle file of its own, and the admission policy for `proxy.test`. */
export function an_authority_bundle() {
    const certificates = forwardingCertificates();
    const directory = mkdtempSync(join(tmpdir(), 'arc-forwarding-'));
    const path = join(directory, 'authorities.pem');
    writeFileSync(path, certificates.authority.pem);
    const options: ForwardedIdentityClientCertificateOptions = { required: true, trustedCertificateAuthoritiesPath: path, allowedDnsNames: ['proxy.test'] };
    return { certificates, path, options, write: (pem: string) => writeFileSync(path, pem), remove: () => rmSync(directory, { recursive: true, force: true }) };
}
