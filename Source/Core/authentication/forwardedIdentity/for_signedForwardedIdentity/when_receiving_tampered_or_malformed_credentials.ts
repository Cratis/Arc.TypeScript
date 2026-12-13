// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import { AuthenticationStatus } from '../../AuthenticationStatus.js';
import { a_verifier, envelope, identity, signedRequest, vectorKey } from './given/a_forwarding_ingress.js';

const principal = (json: object) => Buffer.from(JSON.stringify(json)).toString('base64');

describe('when receiving tampered or malformed forwarded credentials', () => {
    let statuses: Record<string, AuthenticationStatus>;
    beforeEach(async () => {
        const verify = async (request: Request) => (await a_verifier()(request)).status;
        const otherKey = Buffer.from(vectorKey).reverse();
        const notTheSubject = identity({ 'x-ms-client-principal': principal({ identityProvider: 'aad', userId: 'other', userDetails: 'n', userRoles: [], claims: [] }) });
        statuses = {
            name: await verify(signedRequest({}, { headers: identity({ 'x-ms-client-principal-name': 'mallory' }) })),
            tenant: await verify(signedRequest({}, { headers: identity({ 'x-cratis-tenant-id': 'other' }) })),
            method: await verify(signedRequest({}, { method: 'PUT' })),
            path: await verify(signedRequest({}, { target: '/base/a/b' })),
            audience: await verify(signedRequest({ audience: 'other' })),
            key: await verify(signedRequest({ key: otherKey })),
            unknownKeyId: await verify(signedRequest({ keyId: 'k2' })),
            unsigned: await verify(signedRequest({}, { signature: null })),
            extraComponent: await verify(signedRequest({}, { signature: `${envelope()}.x` })),
            unknownVersion: await verify(signedRequest({}, { signature: envelope().replace(/^v1/, 'v2') })),
            repeatedSignature: await verify(signedRequest({}, { signature: `${envelope()}, ${envelope()}` })),
            missingName: await verify(signedRequest({ headers: { 'x-ms-client-principal': identity()['x-ms-client-principal']!, 'x-ms-client-principal-id': 'u' } })),
            subjectMismatch: await verify(signedRequest({ headers: notTheSubject })),
            onBehalf: await verify(signedRequest({ headers: identity({ 'x-cratis-on-behalf-of': 'actor' }) }))
        };
    });
    it('should reject a principal name changed after signing', () => statuses.name!.should.equal(AuthenticationStatus.Failed));
    it('should reject a tenant added after signing', () => statuses.tenant!.should.equal(AuthenticationStatus.Failed));
    it('should reject another method', () => statuses.method!.should.equal(AuthenticationStatus.Failed));
    it('should reject a path that differs only in what an escape means', () => statuses.path!.should.equal(AuthenticationStatus.Failed));
    it('should reject another audience', () => statuses.audience!.should.equal(AuthenticationStatus.Failed));
    it('should reject another key', () => statuses.key!.should.equal(AuthenticationStatus.Failed));
    it('should reject a key id it does not know', () => statuses.unknownKeyId!.should.equal(AuthenticationStatus.Failed));
    it('should reject identity headers without a signature', () => statuses.unsigned!.should.equal(AuthenticationStatus.Failed));
    it('should reject an extra envelope component', () => statuses.extraComponent!.should.equal(AuthenticationStatus.Failed));
    it('should reject an unknown version', () => statuses.unknownVersion!.should.equal(AuthenticationStatus.Failed));
    it('should reject a repeated signature', () => statuses.repeatedSignature!.should.equal(AuthenticationStatus.Failed));
    it('should reject a signed request without a principal name', () => statuses.missingName!.should.equal(AuthenticationStatus.Failed));
    it('should reject a principal that is not the forwarded subject', () => statuses.subjectMismatch!.should.equal(AuthenticationStatus.Failed));
    it('should reject an on-behalf forward, which it does not verify', () => statuses.onBehalf!.should.equal(AuthenticationStatus.Failed));
});
