// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import { field } from '@cratis/fundamentals';
import { allowAnonymous } from '../../../../authorization/allowAnonymous.js';
import { authorize } from '../../../../authorization/authorize.js';
import { withGeneratedMetadata } from '../../../../reflection/registerGeneratedMetadata.js';
import { argument } from '../../argument.js';
import { compileQueries } from '../../compileQueries.js';
import { query } from '../../query.js';
import { readModel } from '../../readModel.js';

class SearchArguments {
    @field(String) term!: string;
}

@readModel()
class SearchWithoutArguments {
    @query({ argumentsModel: SearchArguments }) static find(): string { return ''; }
}

@readModel()
class SearchWithWrongArgumentType {
    @query({ argumentsModel: SearchArguments }, argument('term', Number)) static find(term: number): string { return String(term); }
}

for (const [scenario, type] of [
    ['a missing argument', SearchWithoutArguments],
    ['an argument with the wrong type', SearchWithWrongArgumentType]
] as const) {
    describe(`when compiling an arguments model with ${scenario}`, () => {
        it('should reject the arguments model', () => {
            (() => compileQueries(type, 'Specs')).should.throw(/arguments model does not match/);
        });
    });
}

@readModel()
class ObservablePage {
    @query({ observable: true }) static find(): void { /* compilation does not invoke the method */ }
}

describe('when compiling an observable query with a paged result', () => {
    it('should reject the query', () => {
        const metadata = new Map([[ObservablePage, { queryMethods: new Map([['find', {
            observable: true, result: { cardinality: 'paged' as const, observable: true, nullable: false }
        }]]) }]]);
        (() => withGeneratedMetadata(metadata, () => compileQueries(ObservablePage, 'Specs'))).should.throw(Error);
    });
});

@readModel()
class ConflictingAuthorization {
    @allowAnonymous()
    @authorize()
    @query() static find(): void { /* compilation does not invoke the method */ }
}

describe('when compiling a query requiring both anonymous and authenticated access', () => {
    it('should reject the query', () => {
        (() => compileQueries(ConflictingAuthorization, 'Specs')).should.throw(Error);
    });
});

@readModel()
class UnboundParameters {
    // @ts-expect-error The method takes more parameters than the query declares, which is what the spec rejects.
    @query(argument('id', String)) static find(id: string, other: string): string { return id + other; }
}

describe('when compiling a query with more method parameters than declarations', () => {
    it('should reject the query', () => {
        (() => compileQueries(UnboundParameters, 'Specs')).should.throw(Error);
    });
});

@readModel()
class AmbiguousArguments {
    @query(argument('id', String), argument('ID', String)) static find(id: string, other: string): string { return id + other; }
}

describe('when compiling a query with arguments differing only by case', () => {
    it('should reject the query', () => {
        (() => compileQueries(AmbiguousArguments, 'Specs')).should.throw(Error);
    });
});
