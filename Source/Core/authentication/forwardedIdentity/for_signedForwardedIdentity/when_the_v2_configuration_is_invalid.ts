// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import { generateKeyPairSync } from 'node:crypto';
import type { ForwardedIdentityOptions } from '../ForwardedIdentityOptions.js';
import { InvalidForwardedIdentityConfiguration } from '../InvalidForwardedIdentityConfiguration.js';
import { signedForwardedIdentity } from '../signedForwardedIdentity.js';
import type { ForwardedIdentityV2Options } from '../v2/ForwardedIdentityV2Options.js';
import { publicKeyPem, v2Options } from './given/a_v2_forwarding_ingress.js';

const refusal = (v2: ForwardedIdentityV2Options, options: Partial<ForwardedIdentityOptions> = {}): unknown => {
    try { signedForwardedIdentity({ enabled: true, clientCertificate: { required: true }, v2, ...options }); }
    catch (error) { return error; }
    return undefined;
};
const rsa = generateKeyPairSync('rsa', { modulusLength: 2048 });
const p384 = generateKeyPairSync('ec', { namedCurve: 'P-384' });
const pem = (key: { export(options: { type: 'spki' | 'pkcs8'; format: 'pem' }): string | Buffer }, type: 'spki' | 'pkcs8' = 'spki') =>
    String(key.export({ type, format: 'pem' }));

describe('when the v2 configuration is invalid', () => {
    let refusals: Record<string, unknown>;
    beforeEach(() => {
        refusals = {
            valid: refusal(v2Options()),
            withoutNonceStore: refusal(v2Options({ nonceStore: undefined })),
            withoutPersonDirectory: refusal(v2Options({ personDirectory: undefined })),
            withoutClientCertificate: refusal(v2Options(), { clientCertificate: undefined }),
            audience: refusal(v2Options({ audience: 'Orders API' })),
            noRealmIssuer: refusal(v2Options({ realmIssuer: ' ' })),
            noKeys: refusal(v2Options({ keys: [] })),
            duplicateId: refusal(v2Options({ keys: [{ keyId: 'k1', publicKeyPem }, { keyId: 'k1', publicKeyPem }] })),
            privateKey: refusal(v2Options({ keys: [{ keyId: 'k1', publicKeyPem: pem(p384.privateKey, 'pkcs8') }] })),
            rsaKey: refusal(v2Options({ keys: [{ keyId: 'k1', publicKeyPem: pem(rsa.publicKey) }] })),
            otherCurve: refusal(v2Options({ keys: [{ keyId: 'k1', publicKeyPem: pem(p384.publicKey) }] }))
        };
    });
    it('should accept a complete configuration', () => (refusals.valid === undefined).should.be.true);
    it('should refuse a missing nonce store', () => refusals.withoutNonceStore!.should.be.instanceOf(InvalidForwardedIdentityConfiguration));
    it('should refuse a missing person directory', () => refusals.withoutPersonDirectory!.should.be.instanceOf(InvalidForwardedIdentityConfiguration));
    it('should refuse v2 without required client certificate admission', () => refusals.withoutClientCertificate!.should.be.instanceOf(InvalidForwardedIdentityConfiguration));
    it('should refuse an audience that is not a slug', () => refusals.audience!.should.be.instanceOf(InvalidForwardedIdentityConfiguration));
    it('should refuse a blank realm issuer', () => refusals.noRealmIssuer!.should.be.instanceOf(InvalidForwardedIdentityConfiguration));
    it('should refuse no keys', () => refusals.noKeys!.should.be.instanceOf(InvalidForwardedIdentityConfiguration));
    it('should refuse repeated key ids', () => refusals.duplicateId!.should.be.instanceOf(InvalidForwardedIdentityConfiguration));
    it('should refuse a private key', () => refusals.privateKey!.should.be.instanceOf(InvalidForwardedIdentityConfiguration));
    it('should refuse an RSA key', () => refusals.rsaKey!.should.be.instanceOf(InvalidForwardedIdentityConfiguration));
    it('should refuse a key on another curve', () => refusals.otherCurve!.should.be.instanceOf(InvalidForwardedIdentityConfiguration));
});
