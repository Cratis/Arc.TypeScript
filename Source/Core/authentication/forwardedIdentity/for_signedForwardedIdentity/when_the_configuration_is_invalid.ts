// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import type { ForwardedIdentityOptions } from '../ForwardedIdentityOptions.js';
import { InvalidForwardedIdentityConfiguration } from '../InvalidForwardedIdentityConfiguration.js';
import { signedForwardedIdentity } from '../signedForwardedIdentity.js';
import { vectorKey } from './given/a_forwarding_ingress.js';

const secretBase64 = vectorKey.toString('base64');
const refusal = (options: ForwardedIdentityOptions): unknown => {
    try { signedForwardedIdentity(options); }
    catch (error) { return error; }
    return undefined;
};

describe('when the forwarded identity configuration is invalid', () => {
    let refusals: Record<string, unknown>;
    beforeEach(() => {
        refusals = {
            audience: refusal({ enabled: true, audience: ' ', keys: [{ keyId: 'k1', secretBase64 }] }),
            noKeys: refusal({ enabled: true, audience: 'arc', keys: [] }),
            shortSecret: refusal({ enabled: true, audience: 'arc', keys: [{ keyId: 'k1', secretBase64: Buffer.alloc(16).toString('base64') }] }),
            duplicateId: refusal({ enabled: true, audience: 'arc', keys: [{ keyId: 'k1', secretBase64 }, { keyId: 'k1', secretBase64 }] })
        };
    });
    it('should refuse a blank audience', () => refusals.audience!.should.be.instanceOf(InvalidForwardedIdentityConfiguration));
    it('should refuse no keys', () => refusals.noKeys!.should.be.instanceOf(InvalidForwardedIdentityConfiguration));
    it('should refuse a secret that is not 32 bytes', () => refusals.shortSecret!.should.be.instanceOf(InvalidForwardedIdentityConfiguration));
    it('should refuse repeated key ids', () => refusals.duplicateId!.should.be.instanceOf(InvalidForwardedIdentityConfiguration));
    it('should never put a secret in the message', () => String((refusals.duplicateId as Error).message).should.not.contain(secretBase64));
});
