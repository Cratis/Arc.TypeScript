// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.

/** Whose audiences are asked for. */
export interface AvailabilitySubject {
    readonly tenant?: string;
    readonly user?: string;
    readonly application?: string;
}

/** Who holds which audience. Throwing means the audiences cannot be decided, which is never a denial. */
export interface AudienceSource {
    grants(subject: AvailabilitySubject): readonly string[] | Promise<readonly string[]>;
}

/** The paths an operator suspended. */
export interface SuspensionSource {
    suspended(): readonly string[] | Promise<readonly string[]>;
}

/** An audience or suspension source that tells when it changed, so open observers decide again. */
export interface ChangeSource {
    onChanged(listener: () => void): () => void;
}

/** Audiences by tenant, by user and for the system, and suspended paths, in memory, for specifications and samples. */
export class InMemoryAvailability implements AudienceSource, SuspensionSource, ChangeSource {
    readonly #tenants = new Map<string, Set<string>>();
    readonly #users = new Map<string, Set<string>>();
    readonly #system = new Set<string>();
    readonly #suspended = new Set<string>();
    readonly #listeners = new Set<() => void>();

    grantToTenant(tenant: string, audience: string): void { this.#add(this.#tenants, tenant, audience); }
    grantToUser(user: string, audience: string): void { this.#add(this.#users, user, audience); }
    grantToSystem(audience: string): void { this.#system.add(audience); this.#changed(); }
    withdrawFromTenant(tenant: string, audience: string): void { this.#remove(this.#tenants, tenant, audience); }
    withdrawFromUser(user: string, audience: string): void { this.#remove(this.#users, user, audience); }
    suspend(path: string): void { this.#suspended.add(path); this.#changed(); }
    resume(path: string): void { this.#suspended.delete(path); this.#changed(); }

    grants(subject: AvailabilitySubject): readonly string[] {
        return [...new Set([
            ...subject.tenant === undefined ? [] : this.#tenants.get(subject.tenant) ?? [],
            ...subject.user === undefined ? [] : this.#users.get(subject.user) ?? [],
            ...this.#system
        ])];
    }

    suspended(): readonly string[] { return [...this.#suspended]; }

    onChanged(listener: () => void): () => void {
        this.#listeners.add(listener);
        return () => { this.#listeners.delete(listener); };
    }

    #add(map: Map<string, Set<string>>, key: string, audience: string): void {
        const set = map.get(key) ?? new Set<string>();
        set.add(audience);
        map.set(key, set);
        this.#changed();
    }

    #remove(map: Map<string, Set<string>>, key: string, audience: string): void {
        map.get(key)?.delete(audience);
        this.#changed();
    }

    #changed(): void {
        for (const listener of [...this.#listeners]) listener();
    }
}
