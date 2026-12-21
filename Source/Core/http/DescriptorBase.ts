// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import type { Authorization } from '../authorization/Authorization.js';
import type { ClientContract } from '../introspection/ClientContract.js';
import type { GeneratedReturn } from '../reflection/GeneratedReturn.js';
import type { CallerIdentityBinding } from '../queries/CallerIdentityBinding.js';
import type { AvailabilityExpression } from '../availability/AvailabilityExpression.js';
/** Shared operation description for direct and model-bound definitions. */
export interface DescriptorBase {
    name: string;
    namespace?: string;
    /** @internal Route location when the qualified name includes a read model type. */
    routeNamespace?: string;
    path?: string;
    summary?: string;
    /** @internal Normalized request schema for model-bound artifacts. */
    wireInputSchema?: Record<string, unknown>;
    authorization?: Authorization;
    /** Gates the part on availability: audiences, conditions and named blocks. Decided before authorization. */
    availability?: AvailabilityExpression | readonly AvailabilityExpression[];
    /** @internal Query parameters Arc fills from the authenticated caller; never wire arguments. */
    callerIdentities?: readonly CallerIdentityBinding[];
    clientOutput?: ClientContract;
    /** Source-declared output, available when generated metadata is registered. */
    generatedReturn?: GeneratedReturn;
}
