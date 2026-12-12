// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import type { ArcOptions } from '../ArcOptions.js';

/** Whether the host runs in Development: `environmentName`, otherwise DOTNET_ENVIRONMENT, ASPNETCORE_ENVIRONMENT, then NODE_ENV. */
export function isDevelopmentEnvironment(options: Pick<ArcOptions, 'environmentName'>): boolean {
    const environment = options.environmentName ?? (typeof process === 'undefined' ? undefined :
        process.env.DOTNET_ENVIRONMENT ?? process.env.ASPNETCORE_ENVIRONMENT ?? process.env.NODE_ENV);
    return environment?.toLowerCase() === 'development';
}
