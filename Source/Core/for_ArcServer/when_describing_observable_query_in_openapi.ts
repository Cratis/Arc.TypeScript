// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import { it, should } from 'vitest';
import { z } from 'zod';
import { ArcServer } from '../ArcServer.js';
import { CurrentValueSubject } from '../queries/observable/CurrentValueSubject.js';
import { defineObservableQuery } from '../queries/observable/defineObservableQuery.js';

should();

describe('when describing an observable query in OpenAPI', () => {
    type Schema = { type: string; properties?: Record<string, { type: string }>; required?: string[] };
    let replies: Record<string, { content: Record<string, { schema: Schema }>; description: string }>;

    beforeEach(async () => {
        const server = new ArcServer({ environmentName: 'Development', observableQueries: [defineObservableQuery({
            name: 'Value', schema: z.object({}), observe: () => new CurrentValueSubject(1)
        })] });
        const response = await server.handle(new Request('http://localhost/openapi.json'));
        replies = (await response!.json()).paths['/api/value'].get.responses;
        await server.dispose();
    });

    it('should document SSE', () => { replies['200']?.content['text/event-stream']?.schema.type.should.equal('string'); });
    it('should document pending snapshots', () => { replies['202']?.description.should.equal('No current value'); });
    it('should document wait timeout', () => { replies['408']?.description.should.equal('First-result wait timed out'); });
    it('should document overload', () => { replies['503']?.description.should.equal('Subscription limit reached'); });
    it('should require a string hint on pending snapshots', () => {
        const schema = replies['202']!.content['application/json']!.schema;
        schema.properties!.notReadyHint!.type.should.equal('string');
        schema.required!.should.include('notReadyHint');
    });
    it.each(['200', '400', '403', '408', '500', '503'])('should omit the hint from %s JSON schemas', code => {
        replies[code]!.content['application/json']!.schema.properties!.should.not.have.property('notReadyHint');
    });
    it('should document query result envelopes for protocol responses', () => {
        for (const code of ['202', '408', '503'])
            replies[code]!.content['application/json']!.schema.type.should.equal('object');
    });
});
