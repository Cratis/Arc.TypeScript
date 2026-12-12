// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import { beforeEach, describe, it, should } from 'vitest';
import { RehearsalConfiguration } from '../RehearsalConfiguration.js';

should();
describe('when reading settings for a rehearsal', () => {
    let configuration: RehearsalConfiguration;
    beforeEach(() => {
        configuration = new RehearsalConfiguration({
            PartnerApi: { BaseUrl: 'https://api.partner.com', ApiKey: 'production-key', Timeout: 30 },
            Rehearsals: { staging: { partnerApi: { baseUrl: 'https://sandbox.partner.com' } } }
        });
    });

    it('should use the rehearsal value where it sets one', () =>
        configuration.section('PartnerApi:BaseUrl', 'Staging')!.should.equal('https://sandbox.partner.com'));
    it('should fall back to production for every key the rehearsal leaves out', () =>
        configuration.section('partnerapi', 'Staging')!.should.deep.equal({ BaseUrl: 'https://sandbox.partner.com', ApiKey: 'production-key', Timeout: 30 }));
    it('should read production without a rehearsal', () =>
        configuration.section('PartnerApi:BaseUrl')!.should.equal('https://api.partner.com'));
    it('should read production for a rehearsal that sets nothing', () =>
        configuration.section('PartnerApi:BaseUrl', 'Demo')!.should.equal('https://api.partner.com'));
    it('should report the sections a rehearsal leaves to production', () =>
        configuration.gaps(['PartnerApi', 'Payments'], ['Staging', 'Demo']).should.deep.equal([
            { rehearsal: 'Staging', section: 'Payments' }, { rehearsal: 'Demo', section: 'PartnerApi' }, { rehearsal: 'Demo', section: 'Payments' }]));
});
