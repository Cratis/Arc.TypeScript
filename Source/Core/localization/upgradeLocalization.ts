// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import type { ArcServer } from '../ArcServer.js';
import { mergeVary } from './RequestLocalization.js';
import { serverLocalization } from './serverLocalization.js';

/** Hosting adapter hook for a request already recognized as a WebSocket handshake. */
export function localizeUpgrade(server: ArcServer, request: Request): Headers | undefined {
    const localization = serverLocalization.get(server);
    if (!localization) return undefined;
    const headers = new Headers();
    localization.applyHeaders(headers, localization.select(request, true));
    return headers;
}

/** Merge headers immediately before the WebSocket library writes the HTTP 101. */
export function mergeUpgradeHeaders(lines: string[], localized: Headers): void {
    for (const [key, value] of localized) {
        const prior: string[] = [];
        for (let index = lines.length - 1; index >= 0; index--) {
            const line = lines[index]!;
            const colon = line.indexOf(':');
            if (colon < 0 || line.slice(0, colon).toLowerCase() !== key) continue;
            prior.unshift(line.slice(colon + 1).trim());
            lines.splice(index, 1);
        }
        lines.push(`${key}: ${key === 'vary' ? mergeVary(prior.join(', '), value) : value}`);
    }
}
