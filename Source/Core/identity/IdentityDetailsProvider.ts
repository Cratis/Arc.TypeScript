// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import type { z } from 'zod';
import type { ExecutionContext } from '../execution/ExecutionContext.js';
import type { Principal } from './Principal.js';
import type { WireType } from '../reflection/WireType.js';
/** Details must match the schema, even when returned in an `IdentityDetailsWithRoles` result. */
export interface IdentityDetailsProvider {
    /** Explicit Zod schema, or use detailsType to derive one from @field declarations. */
    readonly schema?: z.ZodType;
    readonly detailsType?: WireType;
    /** Return the details directly, wrap them with display roles, or return undefined to deny the caller. */
    readonly provide: (principal: Principal, context: ExecutionContext) => unknown | Promise<unknown>;
}
