// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.

/**
 * What a verified version 3 forwarded identity proof says about the rehearsal of a request. An absent value is proven
 * absent: the proof covers the rehearsal headers whether they are sent or not.
 */
export interface ForwardedRehearsalProof {
    /** The rehearsal AuthProxy confirmed; undefined means production. */
    readonly rehearsal?: string;
    /** The encoded availability overrides AuthProxy forwarded. */
    readonly overrides?: string;
    /** The override permission AuthProxy confirmed: `none`, `narrow` or `widen`. */
    readonly permission?: string;
}

const proofs = new WeakMap<Request, ForwardedRehearsalProof>();

/** @internal Record the rehearsal a verified v3 proof covers for a request. */
export function recordForwardedRehearsalProof(request: Request, proof: ForwardedRehearsalProof): void {
    proofs.set(request, Object.freeze({ ...proof }));
}

/** @internal Forget any proof recorded for a request, before it is authenticated again. */
export function clearForwardedRehearsalProof(request: Request): void {
    proofs.delete(request);
}

/** The rehearsal a verified v3 forwarded identity proof covers for a request; undefined when no v3 proof was verified. */
export function forwardedRehearsalProofOf(request: Request): ForwardedRehearsalProof | undefined {
    return proofs.get(request);
}
