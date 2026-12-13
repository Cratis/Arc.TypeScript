// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.

/** The headers AuthProxy forwards an on-behalf session with, next to the represented user's `x-ms-client-principal*`. */
export const OnBehalfOfHeaders = Object.freeze({
    /** The actor: base64 of the UTF-8 JSON client principal of the identity acting on behalf of the user. */
    actor: 'x-cratis-on-behalf-actor',
    /** The RS256 compact JWS binding the actor, the represented user, the tenant and the request. */
    assertion: 'x-cratis-on-behalf-assertion'
});
