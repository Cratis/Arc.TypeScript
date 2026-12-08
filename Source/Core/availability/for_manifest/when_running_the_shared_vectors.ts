// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it, should } from 'vitest';
import { decideManifestPart, decodeManifest, ManifestError } from '../manifest.js';

should();
const folder = join(dirname(fileURLToPath(import.meta.url)), '..', 'specification', 'vectors');
const files = readdirSync(folder).filter(_ => _.endsWith('.json')).sort();

interface Case { name: string; part: string; context?: Record<string, unknown>; arguments?: unknown; expect: { available: boolean; reason?: string } }
const cases = files.flatMap(file => {
    const document = JSON.parse(readFileSync(join(folder, file), 'utf-8'));
    expect(document.format).toBe('cratis-availability-vectors');
    expect(document.version).toBe(1);
    return (document.cases as Case[]).map(_ => ({ file: document.name as string, manifest: document.manifest, case: _ }));
});

describe('when running the shared availability vectors', () => {
    it('should find vectors and run cases', () => { files.length.should.be.greaterThan(0); cases.length.should.be.greaterThan(0); });

    for (const { file, manifest, case: vector } of cases) {
        it(`should decide ${file}: ${vector.name}`, async () => {
            const context = { ...vector.context, ...vector.arguments === undefined ? {} : { arguments: vector.arguments } };
            const decision = await decideManifestPart(decodeManifest(manifest), vector.part, context);
            decision.available.should.equal(vector.expect.available);
            if (!vector.expect.available) decision.reason!.should.equal(vector.expect.reason);
        });
    }

    it('should refuse a document that is not a version 1 manifest', () => {
        (() => decodeManifest('{"format": "cratis-availability-manifest", "version": 2}')).should.throw(ManifestError);
        (() => decodeManifest('not json')).should.throw(ManifestError);
    });
});
