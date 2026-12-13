// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
export { AuthenticationStatus } from './AuthenticationStatus.js';
export type { AuthenticationHandler } from './AuthenticationHandler.js';
export type { AuthenticationResult } from './AuthenticationResult.js';
export { microsoftIdentityPlatform, microsoftIdentityClaims } from './microsoftIdentityPlatform.js';
export type { MicrosoftIdentityPlatformOptions } from './microsoftIdentityPlatform.js';
export { InvalidOnBehalfOfConfiguration } from './onBehalfOf/InvalidOnBehalfOfConfiguration.js';
export { OnBehalfOfHeaders } from './onBehalfOf/OnBehalfOfHeaders.js';
export type { OnBehalfOfOptions, OnBehalfOfSigningKey } from './onBehalfOf/OnBehalfOfOptions.js';
export { OnBehalfOfReplayCache } from './onBehalfOf/OnBehalfOfReplayCache.js';
export { onBehalfOfForwardPurpose, onBehalfOfVerifier } from './onBehalfOf/verifyOnBehalfForward.js';
export type { AcceptedOnBehalfOfForward, OnBehalfOfFailure, OnBehalfOfForward, OnBehalfOfVerifier } from './onBehalfOf/verifyOnBehalfForward.js';
export * from './forwardedIdentity/index.js';
export { jwtBearer } from './jwtBearer.js';
export type { JwtBearerOptions } from './jwtBearer.js';
export { ClaimsTransformationStatus, transformed, transformationFailed } from './ClaimsTransformation.js';
export type { ClaimsTransformation, ClaimsTransformationResult } from './ClaimsTransformation.js';
export { RolesProviderStatus, rolesProvided, rolesFailed } from './RolesProvider.js';
export type { RolesProvider, RolesProviderResult } from './RolesProvider.js';
