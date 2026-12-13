// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import { ForwardedIdentityHopAdmission } from '../hop/ForwardedIdentityHopAdmission.js';
import type { RequestTransport } from '../../../http/requestTransport.js';
import { ForwardedIdentityV2Headers, isCoveredByForwardedIdentityV2 } from './ForwardedIdentityV2Headers.js';
import type { ForwardedIdentityV2Rejection } from './ForwardedIdentityV2Rejection.js';
import type { ForwardedIdentityV2Header, ForwardedIdentityV2Request } from './ForwardedIdentityV2Request.js';

const maximumNames = 66;
const maximumLength = 32_768;

/**
 * @internal Take one immutable snapshot of what the host observed, in Arc on .NET's order: an admitted hop, exactly one
 * v2 signature, then every occurrence of the signature, the covered headers and `Authorization`, each exactly once.
 * Fetch `Headers` join repeated values, so the snapshot is read from the host's raw header occurrences.
 */
export function captureForwardedIdentityV2Request(method: string, transport: RequestTransport | undefined, tenantHeader?: string):
    { readonly request: ForwardedIdentityV2Request } | { readonly reason: ForwardedIdentityV2Rejection } {
    if (transport?.hop() !== ForwardedIdentityHopAdmission.Authenticated) return { reason: 'hop' };
    const raw = transport.native?.rawHeaders;
    const target = transport.native?.rawTarget;
    if (!raw || raw.length % 2 !== 0 || typeof target !== 'string') return { reason: 'headers' };
    const occurrences: ForwardedIdentityV2Header[] = [];
    for (let index = 0; index < raw.length; index += 2) occurrences.push({ name: raw[index]!, value: raw[index + 1]! });
    const signatures = occurrences.filter(header => header.name.toLowerCase() === ForwardedIdentityV2Headers.signature);
    if (signatures.length !== 1) return { reason: 'format' };
    if (!signatures[0]!.value.startsWith('v2.')) return { reason: 'version' };
    const captured = occurrences.filter(header => {
        const name = header.name.toLowerCase();
        return name === ForwardedIdentityV2Headers.signature || name === 'authorization' || isCoveredByForwardedIdentityV2(header.name, tenantHeader);
    });
    const counts = new Map<string, number>();
    for (const header of captured) counts.set(header.name.toLowerCase(), (counts.get(header.name.toLowerCase()) ?? 0) + 1);
    if (counts.size > maximumNames || [...counts.values()].some(count => count !== 1) ||
        captured.some(header => header.name.length > maximumLength || header.value.length > maximumLength)) return { reason: 'headers' };
    return { request: { method, rawTarget: target, headers: captured, replaySensitive: true, authenticatedHop: true } };
}
