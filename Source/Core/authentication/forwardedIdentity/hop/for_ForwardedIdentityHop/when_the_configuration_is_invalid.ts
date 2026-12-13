// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import { InvalidForwardedIdentityConfiguration } from '../../InvalidForwardedIdentityConfiguration.js';
import type { ForwardedIdentityClientCertificateOptions } from '../ForwardedIdentityClientCertificateOptions.js';
import { ForwardedIdentityHop } from '../ForwardedIdentityHop.js';
import { an_authority_bundle } from '../for_ForwardedIdentityClientCertificateTrust/given/an_authority_bundle.js';

const refusal = (options: ForwardedIdentityClientCertificateOptions): unknown => {
    try { new ForwardedIdentityHop(options).validate(); }
    catch (error) { return error; }
    return undefined;
};

const refusalWithoutNodeBuiltins = (options: ForwardedIdentityClientCertificateOptions): unknown => {
    const runtime = process as { getBuiltinModule?: unknown };
    const getBuiltinModule = runtime.getBuiltinModule;
    runtime.getBuiltinModule = undefined;
    try { return refusal(options); }
    finally { runtime.getBuiltinModule = getBuiltinModule; }
};

describe('when the client certificate configuration is invalid', () => {
    let refusals: Record<string, unknown>;
    beforeEach(() => {
        const bundle = an_authority_bundle();
        const leaves = an_authority_bundle();
        try {
            const { options } = bundle;
            leaves.write(leaves.certificates.proxy.pem);
            refusals = {
                valid: refusal(options),
                leafBundle: refusal(leaves.options),
                missingBundle: refusal({ ...options, trustedCertificateAuthoritiesPath: `${bundle.path}.missing` }),
                noNames: refusal({ ...options, allowedDnsNames: [] }),
                wildcard: refusal({ ...options, allowedDnsNames: ['*.test'] }),
                shortInterval: refusal({ ...options, reloadIntervalSeconds: 1 }),
                noNodeBuiltins: refusalWithoutNodeBuiltins(options)
            };
        } finally {
            bundle.remove();
            leaves.remove();
        }
    });
    it('should accept a valid configuration', () => (refusals.valid === undefined).should.be.true);
    it('should refuse a bundle that holds no authority', () => refusals.leafBundle!.should.be.instanceOf(InvalidForwardedIdentityConfiguration));
    it('should refuse a bundle that cannot be read', () => refusals.missingBundle!.should.be.instanceOf(InvalidForwardedIdentityConfiguration));
    it('should refuse an empty allow list', () => refusals.noNames!.should.be.instanceOf(InvalidForwardedIdentityConfiguration));
    it('should refuse a wildcard name', () => refusals.wildcard!.should.be.instanceOf(InvalidForwardedIdentityConfiguration));
    it('should refuse a reload interval under 5 seconds', () => refusals.shortInterval!.should.be.instanceOf(InvalidForwardedIdentityConfiguration));
    it('should refuse a runtime without Node.js built-in modules', () => refusals.noNodeBuiltins!.should.be.instanceOf(InvalidForwardedIdentityConfiguration));
});
