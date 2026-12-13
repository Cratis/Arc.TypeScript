// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.

/**
 * Why a v2 forwarded credential was refused. These are the fixed, safe-to-log reason codes of Arc on .NET and of the
 * shared v2 vectors; the response never tells them apart.
 * - `format`: a malformed or repeated envelope.
 * - `version`: an envelope that is not v2 where only v2 is accepted.
 * - `freshness`: a timestamp outside the window.
 * - `key`: an unknown key id.
 * - `request`: an invalid method, path or configured audience.
 * - `headers`: an invalid, repeated or missing covered header.
 * - `bounds`: too many covered headers or too many canonical bytes.
 * - `signature`: the ES256 signature does not verify.
 * - `identity`: an invalid principal or a principal that does not match its subject.
 * - `metadata`: invalid signed credential metadata.
 * - `credential`: a forwarded bearer that is not bound, not verified or not the signed account, or a caller this
 *   envelope cannot build.
 * - `store`: the nonce store could not reserve the nonce.
 * - `replay`: the nonce was used before.
 * - `hop`: the immediate peer did not present an admitted client certificate.
 */
export type ForwardedIdentityV2Rejection = 'format' | 'version' | 'freshness' | 'key' | 'request' | 'headers' | 'bounds' | 'signature' |
    'identity' | 'metadata' | 'credential' | 'store' | 'replay' | 'hop';
