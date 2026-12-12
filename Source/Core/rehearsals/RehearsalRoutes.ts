// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.

/** The routes Arc serves for rehearsals and availability overrides. */
export const RehearsalRoutes = {
    /** The declared rehearsals and their presets; a discovery endpoint. */
    rehearsals: '/.cratis/rehearsals',
    /** What AuthProxy confirms a selection against; needs an authenticated caller. */
    selectable: '/.cratis/rehearsals/selectable',
    /** The declared audiences, the request's overrides and the entries overrides are encoded against; a discovery endpoint. */
    availabilityModel: '/.cratis/availability/model'
} as const;
