// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import { generateKeyPairSync } from 'node:crypto';
import { InvalidOnBehalfOfConfiguration } from '../InvalidOnBehalfOfConfiguration.js';
import { onBehalfOfVerifier } from '../verifyOnBehalfForward.js';
import { claimsFor, forwardHeaders, keyId, now, options, publicKeyPem, representedPrincipal, signed } from './given/an_authproxy_signer.js';

const refusal = (configured: Parameters<typeof onBehalfOfVerifier>[0]) => {
    try { onBehalfOfVerifier(configured); return undefined; }
    catch (error) { return error; }
};

describe('when configuring on-behalf forwarding', () => {
    it('should refuse options without an audience', () => refusal(options({ audience: '' }))!.should.be.instanceOf(InvalidOnBehalfOfConfiguration));
    it('should refuse options without signing keys', () => refusal(options({ signingKeys: [] }))!.should.be.instanceOf(InvalidOnBehalfOfConfiguration));
    it('should refuse a repeated key identifier', () => refusal(options({ signingKeys: [{ keyId, publicKeyPem: publicKeyPem() }, { keyId, publicKeyPem: publicKeyPem() }] }))!
        .should.be.instanceOf(InvalidOnBehalfOfConfiguration));
    it('should refuse a private key', () => refusal(options({ signingKeys: [{ keyId, publicKeyPem: '-----BEGIN PRIVATE KEY-----\nAAAA\n-----END PRIVATE KEY-----' }] }))!
        .should.be.instanceOf(InvalidOnBehalfOfConfiguration));
    it('should refuse a key that is not PEM', () => refusal(options({ signingKeys: [{ keyId, publicKeyPem: 'not a key' }] }))!
        .should.be.instanceOf(InvalidOnBehalfOfConfiguration));

    it('should refuse every forward signed while a key is shorter than 2048 bits, and report it', async () => {
        const short = generateKeyPairSync('rsa', { modulusLength: 1024 });
        const problems: string[] = [];
        const verifier = onBehalfOfVerifier(options({ signingKeys: [{ keyId, publicKeyPem: publicKeyPem(short.publicKey) }] }), undefined, problem => problems.push(problem));
        const headers = forwardHeaders(signed(claimsFor(), {}, short.privateKey));
        const outcome = await verifier.verify({ principal: representedPrincipal, principalId: 'user-id', represented: { identityProvider: 'aad', userId: 'user-id',
            userDetails: 'user@cratis.io', userRoles: [], claims: [] }, actor: headers.get('x-cratis-on-behalf-actor'), assertion: headers.get('x-cratis-on-behalf-assertion'),
        tenant: null, method: 'POST', path: '/api/tickets/close' }, now);
        [outcome, problems.length].should.deep.equal([{ failure: 'misconfigured' }, 1]);
    });
});
