// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import type { ParameterArgument } from './ParameterArgument.js';
import type { ParameterService } from './ParameterService.js';
import type { ParameterOptions } from './ParameterOptions.js';
import type { ParameterCallerIdentity } from './ParameterCallerIdentity.js';
/** Query parameter declaration: a wire argument, an injected service or a caller-identity value. */
export type Parameter = ParameterArgument | ParameterService | ParameterOptions | ParameterCallerIdentity;
