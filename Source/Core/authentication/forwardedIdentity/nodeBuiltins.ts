// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import type * as NodeCrypto from 'node:crypto';
import type * as NodeFileSystem from 'node:fs';

/** @internal The Node.js built-ins that client certificate admission and v2 verification need. */
export interface NodeBuiltins {
    readonly crypto: typeof NodeCrypto;
    readonly fs: typeof NodeFileSystem;
}

interface BuiltinModuleLoader {
    getBuiltinModule?(id: string): object | undefined;
}

/**
 * @internal Load the Node.js built-ins when they are needed, through `process.getBuiltinModule` (Node.js 22.3 and later,
 * Deno and Bun). A static import would tie the portable Fetch entry to Node.js, and neither feature can work without a host
 * that reads the TLS client certificate off its socket.
 * @returns undefined when the runtime offers no Node.js built-ins.
 */
export function nodeBuiltins(): NodeBuiltins | undefined {
    const loader = (globalThis as { process?: BuiltinModuleLoader }).process;
    const crypto = loader?.getBuiltinModule?.('node:crypto') as typeof NodeCrypto | undefined;
    const fs = loader?.getBuiltinModule?.('node:fs') as typeof NodeFileSystem | undefined;
    return crypto && fs ? { crypto, fs } : undefined;
}
