// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import { physicalRehearsalName } from '@cratis/arc.core';
import { EventStoreNamespaceName } from '@cratis/chronicle';
import { branchNamespaceSeparator } from '@cratis/chronicle/branches';

/** A tenant id that cannot name a Chronicle namespace. */
export class TenantIdIsNotAValidNamespace extends Error {
    constructor(tenantId: string) {
        super(`The tenant '${tenantId}' cannot name a Chronicle namespace: a tenant id holds no '${branchNamespaceSeparator}' or ','`);
        this.name = 'TenantIdIsNotAValidNamespace';
    }
}

/**
 * Maps between tenants, rehearsals and the namespaces Chronicle addresses them as. Chronicle addresses the rehearsal
 * `Staging` of the namespace `acme` as `acme~staging`, a branch of main as `acme~main~{suffix}` and a branch of the
 * rehearsal as `acme~staging~{suffix}`. A namespace of its own never holds the separator.
 */
export const RehearsalNamespaces = {
    /** The separator between a namespace and the rehearsal or branch it is scoped to. */
    separator: branchNamespaceSeparator,
    /** The segment naming main as the origin of a branch. */
    mainSegment: 'main',

    /**
     * The production namespace of a tenant: Chronicle's default namespace when there is no tenant.
     * @throws {@link TenantIdIsNotAValidNamespace} when the tenant id holds the separator or a comma, so a tenant can never
     * address another tenant's rehearsal or a namespace folded from a repeated header.
     */
    productionFor(tenantId: string | undefined): string {
        if (tenantId === undefined) return EventStoreNamespaceName.default.value;
        if (tenantId.includes(branchNamespaceSeparator) || tenantId.includes(',')) throw new TenantIdIsNotAValidNamespace(tenantId);
        return tenantId;
    },

    /** The namespace a rehearsal of a production namespace is addressed as; the production namespace itself without one. */
    for(production: string, rehearsal: string | undefined): string {
        return rehearsal === undefined ? production : `${production}${branchNamespaceSeparator}${physicalRehearsalName(rehearsal)}`;
    },

    /** The production namespace of a namespace, whatever rehearsal or branch it addresses. */
    productionOf(namespace: string): string {
        const separator = namespace.indexOf(branchNamespaceSeparator);
        return separator < 0 ? namespace : namespace.slice(0, separator);
    },

    /** The lowercased name of the rehearsal a namespace belongs to; undefined for production and a branch of main. */
    rehearsalOf(namespace: string): string | undefined {
        const segments = namespace.split(branchNamespaceSeparator);
        if (segments.length < 2 || segments.length > 3 || !segments[1]) return undefined;
        return segments.length === 3 && segments[1] === RehearsalNamespaces.mainSegment ? undefined : segments[1];
    }
} as const;
