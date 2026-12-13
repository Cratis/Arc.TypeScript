// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import { describe, it } from 'vitest';
import type { ExecutionContext } from '../../execution/ExecutionContext.js';
import { requestContext } from '../../execution/RequestContextStore.js';
import { Severity } from '../../validation/Severity.js';
import { productionRehearsalContext } from '../RehearsalContext.js';
import { ReadModelOverlay } from '../ReadModelOverlay.js';
import { currentReadModelOverlay, enterReadModelOverlay } from '../readModelOverlays.js';
import { Rehearsals } from '../Rehearsals.js';

const inStaging: ExecutionContext = { correlationId: 'c', principal: undefined, tenantId: undefined, signal: new AbortController().signal,
    allowedSeverity: Severity.Warning, rehearsal: { ...productionRehearsalContext, rehearsal: new Rehearsals([{ name: 'Staging' }]).get('Staging') } };
const branch = ReadModelOverlay.forBranch('abcdefghij', undefined, 7n);

describe('when getting the current overlay', () => {
    it('should read production outside a rehearsal', () => currentReadModelOverlay().isProduction.should.be.true);
    it('should read the rehearsal the work runs in', () =>
        requestContext.run(inStaging, () => currentReadModelOverlay()).suffixes.should.deep.equal(['staging']));
    it('should read the rehearsal of a given context', () => currentReadModelOverlay(inStaging).suffixes.should.deep.equal(['staging']));
    it('should read an entered overlay over the rehearsal', () =>
        requestContext.run(inStaging, () => enterReadModelOverlay(branch, () => currentReadModelOverlay())).should.equal(branch));
    it('should keep the entered overlay across awaits', async () =>
        (await enterReadModelOverlay(branch, async () => { await new Promise(resolve => setTimeout(resolve, 1)); return currentReadModelOverlay(); })).should.equal(branch));
    it('should leave the entered overlay when the work completes', () => {
        enterReadModelOverlay(branch, () => undefined);
        currentReadModelOverlay().isProduction.should.equal(true);
    });
});
