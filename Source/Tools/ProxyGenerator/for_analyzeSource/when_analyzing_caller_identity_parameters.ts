// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import { resolve } from 'node:path';
import { analyzeSource } from '../analyzeSource.js';
import { renderSource } from '../renderSource.js';

const root = resolve(import.meta.dirname, 'given/identity_project');

describe('when analyzing a query with equivalent caller identity spellings', () => {
    let analysis: ReturnType<typeof analyzeSource>;
    beforeEach(() => { analysis = analyzeSource(resolve(root, 'tsconfig.json'), resolve(root, 'artifacts'), '', true); });
    it('should expose only the ordinary argument in the client contract', () => {
        analysis.operations[0]!.fields.map(field => field.name).should.deep.equal(['filter']);
    });
    it('should not put either spelling of the caller identities on the proxy or its metadata', () => {
        [...renderSource(analysis).values()].join('\n').should.not.match(/caller_?(id|name)/i);
    });
});

describe('when analyzing a caller identity parameter that is not a string', () => {
    const number = resolve(import.meta.dirname, 'given/identity_number_project');
    let failure: Error | undefined;
    beforeEach(() => {
        try { analyzeSource(resolve(number, 'tsconfig.json'), resolve(number, 'artifacts'), '', true); } catch (error) { failure = error as Error; }
    });
    it('should fail generation, naming the parameter', () => { (failure?.message ?? '').should.contain('userId').and.contain('string'); });
});

describe('when analyzing a caller identity declared in another position than its parameter', () => {
    const reversed = resolve(import.meta.dirname, 'given/identity_reversed_project');
    let failure: Error | undefined;
    beforeEach(() => {
        try { analyzeSource(resolve(reversed, 'tsconfig.json'), resolve(reversed, 'artifacts'), '', true); } catch (error) { failure = error as Error; }
    });
    it('should fail generation, naming the identity and its position', () => { (failure?.message ?? '').should.contain('owner').and.contain('position 2'); });
});

describe('when analyzing a caller identity whose name registration refuses', () => {
    const invalid = resolve(import.meta.dirname, 'given/identity_invalid_name_project');
    let failure: Error | undefined;
    beforeEach(() => {
        try { analyzeSource(resolve(invalid, 'tsconfig.json'), resolve(invalid, 'artifacts'), '', true); } catch (error) { failure = error as Error; }
    });
    it('should fail generation with an invalid-name diagnostic', () => {
        (failure?.message ?? '').should.contain('caller identity CALLER-ID is not a valid parameter name');
    });
});
