// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import { audienceEntryPrefix, partEntryPrefix, type AvailabilityOverrideManifest } from './AvailabilityOverrideManifest.js';
import type { AvailabilityOverrides } from './AvailabilityOverrides.js';

/** What an override does to one entry; the values are the two bits of the entry. */
export enum AvailabilitySwitch { None = 0, On = 1, Off = 2 }

/** Why encoded overrides were dropped. */
export enum OverrideDecodeFailure {
    Malformed = 'Malformed',
    UnsupportedEncoding = 'UnsupportedEncoding',
    ManifestVersionMismatch = 'ManifestVersionMismatch',
    UnassignedSwitchValue = 'UnassignedSwitchValue'
}

/** The version prefix of the encoding. */
export const availabilityOverrideEncodingVersion = 'v1';

/** The longest encoded value that is read. */
export const maximumAvailabilityOverridesLength = 16384;

const alphabet = /^[A-Za-z0-9_-]*$/;
const hex = /^[0-9a-f]{16}$/;
const bytesFor = (entries: number): number => Math.ceil(entries * 2 / 8);
const shiftOf = (index: number): number => (index % 4) * 2;

function toBase64Url(bytes: Uint8Array): string {
    return btoa(String.fromCharCode(...bytes)).replace(/=+$/, '').replaceAll('+', '-').replaceAll('/', '_');
}

function fromBase64Url(value: string): Uint8Array | undefined {
    if (value.length % 4 === 1 || !alphabet.test(value)) return undefined;
    const binary = atob(value.replaceAll('-', '+').replaceAll('_', '/') + '='.repeat((4 - value.length % 4) % 4));
    const bytes = Uint8Array.from(binary, character => character.charCodeAt(0));
    // Only the canonical spelling is accepted: the unused bits of the last character must be zero.
    return toBase64Url(bytes) === value ? bytes : undefined;
}

function hasBitsBeyondEntries(bytes: Uint8Array, entries: number): boolean {
    const used = entries * 2 - (bytes.length - 1) * 8;
    const last = bytes.at(-1) ?? 0;
    return bytes.length * 8 > entries * 2 && (used <= 0 ? last !== 0 : (last >> used) !== 0);
}

/**
 * Encode switches against a manifest as `v1.<manifestVersion>.<base64url without padding>`: two bits per entry in entry
 * order, least significant bit first, trailing zero bytes left out. Switches for entries the manifest does not list are ignored.
 */
export function encodeAvailabilityOverrides(manifest: AvailabilityOverrideManifest,
    switches: Readonly<Record<string, AvailabilitySwitch>>): string {
    const bytes = new Uint8Array(bytesFor(manifest.entries.length));
    manifest.entries.forEach((entry, index) => {
        const value = Object.hasOwn(switches, entry) ? switches[entry]! : AvailabilitySwitch.None;
        if (value === AvailabilitySwitch.On || value === AvailabilitySwitch.Off)
            bytes[index >> 2] = (bytes[index >> 2] ?? 0) | (value << shiftOf(index));
    });
    let length = bytes.length;
    while (length > 0 && bytes[length - 1] === 0) length--;
    return `${availabilityOverrideEncodingVersion}.${manifest.version}.${toBase64Url(bytes.subarray(0, length))}`;
}

/**
 * Decode overrides against a manifest. A value of another encoding or manifest version, with the reserved `11` switch,
 * or malformed in any way is refused as a whole: the caller drops it and never fails the request for it.
 */
export function decodeAvailabilityOverrides(text: string, manifest: AvailabilityOverrideManifest):
    { readonly overrides: AvailabilityOverrides } | { readonly failure: OverrideDecodeFailure } {
    const malformed = { failure: OverrideDecodeFailure.Malformed } as const;
    if (text.length > maximumAvailabilityOverridesLength) return malformed;
    const parts = text.split('.');
    if (parts.length !== 3) return malformed;
    const [version, manifestVersion, bits] = parts as [string, string, string];
    if (version !== availabilityOverrideEncodingVersion) return { failure: OverrideDecodeFailure.UnsupportedEncoding };
    if (!hex.test(manifestVersion)) return malformed;
    if (manifestVersion !== manifest.version) return { failure: OverrideDecodeFailure.ManifestVersionMismatch };
    const bytes = fromBase64Url(bits);
    const count = manifest.entries.length;
    if (!bytes || bytes.length > bytesFor(count) || hasBitsBeyondEntries(bytes, count)) return malformed;
    const overrides = { enabledAudiences: [] as string[], disabledAudiences: [] as string[], enabledPaths: [] as string[], disabledPaths: [] as string[] };
    for (let index = 0; index < count && index >> 2 < bytes.length; index++) {
        const value = (bytes[index >> 2]! >> shiftOf(index)) & 3;
        if (value === 3) return { failure: OverrideDecodeFailure.UnassignedSwitchValue };
        if (value === AvailabilitySwitch.None) continue;
        const on = value === AvailabilitySwitch.On;
        const entry = manifest.entries[index]!;
        if (entry.startsWith(audienceEntryPrefix))
            (on ? overrides.enabledAudiences : overrides.disabledAudiences).push(entry.slice(audienceEntryPrefix.length));
        else if (entry.startsWith(partEntryPrefix))
            (on ? overrides.enabledPaths : overrides.disabledPaths).push(entry.slice(partEntryPrefix.length));
    }
    return { overrides: Object.freeze(overrides) };
}
