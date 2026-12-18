// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import type { NativeRequestContext } from './NativeRequestContext.js';

/** Wire metadata available before resolving a host-authenticated principal. */
export type NativeRequestTransport = Pick<NativeRequestContext, 'secure' | 'authority' | 'rawHeaders'>;
