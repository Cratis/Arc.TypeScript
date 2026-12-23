// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import { describe, it, should } from 'vitest';
import { BSON } from 'mongodb';
import type { Document } from 'mongodb';
import { ConceptAs, field, TimeOnly } from '@cratis/fundamentals';
import { MongoDocumentCodec } from '../MongoDocumentCodec.js';

should();
class OpeningTime extends ConceptAs<TimeOnly> { static readonly valueType = TimeOnly; }
class Shop {
    @field(String) id!: string;
    @field(TimeOnly) time!: TimeOnly;
    @field(OpeningTime) opening!: OpeningTime;
}

class ShopByTime { @field(TimeOnly) id!: TimeOnly; }
class ShopByOpening { @field(OpeningTime) id!: OpeningTime; }

describe('when decoding a time only', () => {
    const codec = new MongoDocumentCodec(Shop);
    const stored = (document: Document) => BSON.deserialize(BSON.serialize({ _id: 'one', ...document }));

    it.each([
        ['a date at midnight', new Date(0), '00:00:00.0000000'],
        ['a date in the last second', new Date(86399123), '23:59:59.1230000'],
        ['text with seven digits', '23:59:59.1234567', '23:59:59.1234567'],
        ['text at midnight', '00:00:00.0000000', '00:00:00.0000000']
    ])('should read %s', (_, value, expected) => {
        const model = codec.deserialize(stored({ time: value, opening: value }));
        model.time.equals(TimeOnly.parse(expected)).should.equal(true);
        model.opening.should.be.instanceOf(OpeningTime);
        model.opening.value.equals(TimeOnly.parse(expected)).should.equal(true);
    });

    it.each(['23:59:59.123', '23:59:59.123456', '23:59:59.12345678', '23:59:59', '24:00:00.0000000',
        ' 23:59:59.1234567', '23:59:59.1234567\n', ''])('should reject the text %j', value => {
        const message = 'MongoDB TimeOnly text requires the form HH:mm:ss.fffffff';
        (() => codec.deserialize(stored({ time: value }))).should.throw(TypeError, message);
        (() => codec.deserialize(stored({ opening: value }))).should.throw(TypeError, message);
    });

    it('should read an identity only from a date', () => {
        for (const type of [ShopByTime, ShopByOpening])
            (() => new MongoDocumentCodec<object>(type).deserialize({ _id: '23:59:59.1230000' }))
                .should.throw(TypeError, 'MongoDB TimeOnly identity requires a date');
        new MongoDocumentCodec(ShopByTime).deserialize({ _id: new Date(86399123) }).id
            .equals(TimeOnly.parse('23:59:59.123')).should.equal(true);
        new MongoDocumentCodec(ShopByOpening).deserialize({ _id: new Date(86399123) }).id.value
            .equals(TimeOnly.parse('23:59:59.123')).should.equal(true);
    });

    it('should still write a date', () => {
        const model = codec.deserialize(stored({ time: '23:59:59.1234567', opening: '23:59:59.1234567' }));
        const document = codec.serialize(model);
        document.time.should.deep.equal(new Date(86399123));
        document.opening.should.deep.equal(new Date(86399123));
    });
});
