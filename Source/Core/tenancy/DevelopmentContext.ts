// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.

/** An HTTP header a development tool such as Lens sends with the selected user and tenant. */
export interface DevelopmentHeader {
    /** The header name. */
    readonly name: string;
    /** The default value; it may use variables such as `{user.id}`, `{user.name}`, `{user.roles}`, `{user.claims.org_id}` and `{tenant.id}`. A header the tool cannot fill is left out. */
    readonly value?: string;
    /** What the header is for, shown to the developer. */
    readonly description?: string;
}

/** What `GET /.cratis/context` tells a development tool, besides the tenant header, which follows the tenancy options. */
export interface DevelopmentContext {
    /** Say the headers carry the identity, so the tool leaves out the Microsoft `x-ms-client-principal*` ones. */
    readonly replaceIdentityHeaders?: boolean;
    /** The headers the tool sends with the selected user and tenant. */
    readonly headers?: readonly DevelopmentHeader[];
}
