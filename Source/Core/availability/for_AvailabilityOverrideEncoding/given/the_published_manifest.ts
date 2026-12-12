// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import { createAvailabilityOverrideManifest, type AvailabilityOverrideManifest } from '../../AvailabilityOverrideManifest.js';

/** The manifest of the published override vector, shared by every Arc implementation: version `69cd5d8b63aa83f5`. */
export const the_published_manifest = (): Promise<AvailabilityOverrideManifest> =>
    createAvailabilityOverrideManifest(['Preview', 'Plus'], ['Fleet/Billing', 'Fleet']);

/** Plus switched on and Fleet/Billing switched off. */
export const the_published_overrides = 'v1.69cd5d8b63aa83f5.gQ';
