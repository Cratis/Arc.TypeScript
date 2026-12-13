// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import { rehearsalRefusalWireForm, type RehearsalRefusal } from './RehearsalRefusal.js';

/** A request asked for a rehearsal it may not run in. It is refused with 403, never run in production instead. */
export class RehearsalNotAllowed extends Error {
    readonly status = 403;

    constructor(readonly refusal: RehearsalRefusal) {
        super(`The requested rehearsal is not allowed: ${refusal}`);
        this.name = 'RehearsalNotAllowed';
    }

    /** The 403 answering the request, with the refusal in its wire form: `{ "refusal": "not-available" }`. */
    toResponse(): Response {
        return new Response(JSON.stringify({ refusal: rehearsalRefusalWireForm(this.refusal) }), { status: this.status,
            headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' } });
    }
}
