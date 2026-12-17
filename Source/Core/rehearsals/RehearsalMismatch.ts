// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.

/** Production on the wire: in `x-cratis-expected-rehearsal` and as the effective rehearsal of a mismatch. */
export const productionRehearsalWireForm = 'production';

/**
 * A request expects another rehearsal than the one it runs in (`x-cratis-expected-rehearsal`). It is refused with 409 before
 * it is audited or handled, so a page loaded in one rehearsal never writes into another after a switch.
 */
export class RehearsalMismatch extends Error {
    readonly status = 409;

    /** @param effective The rehearsal the request runs in: its name, or `production`. */
    constructor(readonly effective: string) {
        super(`The request expects another rehearsal than the one it runs in: ${effective}`);
        this.name = 'RehearsalMismatch';
    }

    /** The body answering the request: `{ "refusal": "rehearsal-mismatch", "effective": "<name or production>" }`. */
    get body(): { refusal: 'rehearsal-mismatch'; effective: string } {
        return { refusal: 'rehearsal-mismatch', effective: this.effective };
    }

    /** The 409 answering the request. */
    toResponse(): Response {
        return new Response(JSON.stringify(this.body), { status: this.status,
            headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' } });
    }
}

/**
 * The effective rehearsal when the `x-cratis-expected-rehearsal` of a request does not match the one it runs in, or undefined when
 * it may run, as Arc on .NET decides. Absent is no claim. Anything but exactly the effective rehearsal, ignoring case and surrounding
 * whitespace, is a mismatch: an empty value, and a header sent more than once (its values arrive joined with a comma) included.
 */
export function rehearsalMismatchOf(expected: string | null, effective: string | undefined): string | undefined {
    if (expected === null) return undefined;
    const actual = effective ?? productionRehearsalWireForm;
    return expected.trim().toLowerCase() === actual.toLowerCase() ? undefined : actual;
}
