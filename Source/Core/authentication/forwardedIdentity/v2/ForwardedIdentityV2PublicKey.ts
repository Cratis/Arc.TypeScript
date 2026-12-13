// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import type { KeyObject } from 'node:crypto';
import { InvalidForwardedIdentityConfiguration } from '../InvalidForwardedIdentityConfiguration.js';
import { nodeBuiltins, type NodeBuiltins } from '../nodeBuiltins.js';
import { isForwardedIdentityV2KeyId } from './ForwardedIdentityV2Envelope.js';

/** @internal Public-only P-256 verification material for one key id. */
export class ForwardedIdentityV2PublicKey {
    private constructor(readonly keyId: string, readonly key: KeyObject, private readonly crypto: NodeBuiltins['crypto']) { }

    /**
     * Import one public-only P-256 key in PEM form.
     * @throws {@link InvalidForwardedIdentityConfiguration} when the id is invalid, the PEM is private, not one key, or not P-256,
     * or the runtime offers no Node.js built-ins.
     */
    static fromPem(keyId: unknown, pem: unknown): ForwardedIdentityV2PublicKey {
        const name = isForwardedIdentityV2KeyId(keyId) ? keyId : '?';
        const invalid = (reason: string) => new InvalidForwardedIdentityConfiguration(`v2 key '${name}' ${reason}`);
        if (!isForwardedIdentityV2KeyId(keyId)) throw new InvalidForwardedIdentityConfiguration('every v2 key needs an id of 1 to 64 of A-Z, a-z, 0-9, _ and -');
        if (typeof pem !== 'string' || !pem.trim() || pem.includes('PRIVATE KEY') || (pem.match(/-----BEGIN /g) ?? []).length !== 1 ||
            !pem.includes('-----BEGIN PUBLIC KEY-----')) throw invalid('must be one public key in PEM form');
        const crypto = nodeBuiltins()?.crypto;
        if (!crypto) throw invalid('needs a runtime with Node.js built-in modules');
        let key: KeyObject;
        try { key = crypto.createPublicKey({ key: pem, format: 'pem' }); }
        catch { throw invalid('could not be imported'); }
        if (key.type !== 'public' || key.asymmetricKeyType !== 'ec' || key.asymmetricKeyDetails?.namedCurve !== 'prime256v1')
            throw invalid('must be a P-256 public key');
        return new ForwardedIdentityV2PublicKey(keyId, key, crypto);
    }

    /** Verify a fixed-width IEEE P1363 `r || s` ES256 signature; high-S is accepted, invalid scalars are not. */
    verify(bytes: Buffer, signature: Buffer): boolean {
        try { return this.crypto.verify('sha256', bytes, { key: this.key, dsaEncoding: 'ieee-p1363' }, signature); }
        catch { return false; }
    }
}
