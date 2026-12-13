// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import { beforeEach, describe, it, should } from 'vitest';
import type { ExecutionContext } from '../../execution/ExecutionContext.js';
import { requestContext } from '../../execution/RequestContextStore.js';
import { productionRehearsalContext } from '../RehearsalContext.js';
import { RehearsalInstances } from '../RehearsalInstances.js';
import { Rehearsals } from '../Rehearsals.js';
import { Severity } from '../../validation/Severity.js';

should();
describe('when resolving instances per rehearsal', () => {
    let disposed: string[];
    let instances: RehearsalInstances<{ rehearsal: string; [Symbol.dispose](): void }>;
    let current: string;
    beforeEach(async () => {
        disposed = [];
        instances = new RehearsalInstances(rehearsal => ({ rehearsal: rehearsal ?? 'production',
            [Symbol.dispose]() { disposed.push(rehearsal ?? 'production'); } }));
        const context: ExecutionContext = { correlationId: 'c', principal: undefined, tenantId: undefined, signal: new AbortController().signal,
            allowedSeverity: Severity.Warning, rehearsal: { ...productionRehearsalContext,
                rehearsal: new Rehearsals([{ name: 'Staging' }]).get('Staging') } };
        current = requestContext.run(context, () => instances.current.rehearsal);
        instances.for('STAGING');
        instances.for();
        await instances[Symbol.asyncDispose]();
    });

    it('should give the instance of the rehearsal the request runs in', () => current.should.equal('Staging'));
    it('should keep one instance per rehearsal, without regard to case, and dispose each once', () =>
        disposed.should.deep.equal(['Staging', 'production']));
});
