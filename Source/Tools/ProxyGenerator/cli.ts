#!/usr/bin/env node
// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import { readFile, stat } from 'node:fs/promises';
import { isAbsolute } from 'node:path';
import { generateClient } from './generate.js';
import { generateFromSource } from './generateFromSource.js';
import { renderGeneratedMetadata } from './renderGeneratedMetadata.js';
import { checkGeneratedMetadata } from './publishGeneratedMetadata.js';
import { parseSourceOptions } from './parseSourceOptions.js';
import { watchSource } from './watchSource.js';

const usage = 'Usage: arc-proxygenerator --project <tsconfig> --artifacts <folder> --output <folder>' +
    ' [--metadata <file> | --use-generated-metadata] [--check-metadata | --watch] [--watch-poll-interval <ms>]' +
    ' [--root-namespace <namespace>] [--api-prefix=<prefix>] [--segments-to-skip <number>]' +
    ' [--use-proxy-file-suffix] [--skip-index-generation] [--skip-output-deletion] [--emit-interfaces] [--skip-react-hooks]' +
    ' [--scalar-concept-subclasses]' +
    ' [--type-mapping <Type>=<package>[#<export>]]...';

const manifestLimit = 4 * 1024 * 1024;

function isInvalidManifestUsage(manifestPath: string | undefined, outputRoot: string | undefined, extra: string | undefined): boolean {
    return !manifestPath || !outputRoot || !!extra || !isAbsolute(manifestPath) || !isAbsolute(outputRoot);
}

const hasProjectArgument = (): boolean => process.argv.slice(2).some(value => value === '--project' || value.startsWith('--project='));

function assertCheckable(metadata: string | undefined, watch: boolean | undefined): void {
    if (!metadata || watch) throw new Error('--check-metadata requires --metadata and cannot watch');
}

async function generateManifest(): Promise<void> {
    const [manifestPath, outputRoot, extra] = process.argv.slice(2);
    if (isInvalidManifestUsage(manifestPath, outputRoot, extra))
        throw new Error('Usage: arc-proxygenerator <absolute-manifest.json> <existing-absolute-output-directory>');
    if ((await stat(manifestPath!)).size > manifestLimit) throw new Error('Client manifest exceeds 4 MiB input limit');
    const source = await readFile(manifestPath!, 'utf8');
    if (Buffer.byteLength(source) > manifestLimit) throw new Error('Client manifest exceeds 4 MiB input limit');
    const changed = await generateClient(JSON.parse(source) as unknown, outputRoot!);
    process.stdout.write(`Generated ${changed.length} changed client file(s)\n`);
}

async function main(): Promise<void> {
    if (process.argv.includes('--help')) { process.stdout.write(`${usage}\n`); return; }
    if (!hasProjectArgument()) {
        await generateManifest();
        return;
    }
    const { configuration, watch, checkMetadata } = parseSourceOptions(process.argv.slice(2), usage);
    if (checkMetadata) {
        assertCheckable(configuration.metadata, watch);
        await checkGeneratedMetadata(configuration.metadata!,
            renderGeneratedMetadata(configuration.project, configuration.artifacts, configuration.metadata!));
        process.stdout.write('Generated artifact metadata is current (1 module)\n');
        return;
    }
    const generate = async (): Promise<void> => {
        const changed = await generateFromSource(configuration);
        process.stdout.write(`Generated ${changed.length} changed file(s)\n`);
    };
    await generate();
    if (watch) await watchSource(configuration, generate);
}
main().catch(error => { console.error(error); process.exitCode = 1; });
