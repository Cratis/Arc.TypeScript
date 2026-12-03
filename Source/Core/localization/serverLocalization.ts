// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import type { ArcServer } from '../ArcServer.js';
import type { RequestLocalization } from './RequestLocalization.js';
import type { MessageCatalogs } from './MessageCatalog.js';

export const serverLocalization = new WeakMap<ArcServer, RequestLocalization>();
export const serverCatalogs = new WeakMap<ArcServer, MessageCatalogs>();
