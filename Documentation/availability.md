---
title: Availability
description: Decide which commands and read models exist for a caller, by audience, condition and suspension, before authorization, and let clients navigate the answer as a tree.
---

Authorization asks who may call. Availability asks what is offered at all: a feature on a paid plan, a preview for some tenants, a part an operator switched off. A part that is not available is refused as such before authorization, validation or the handler runs, and clients can ask what is not available to the caller and hide it.

## Turn it on

Without `availability` everything is available and nothing is decided.

```ts
import { InMemoryAvailability } from '@cratis/arc.core';

const memory = new InMemoryAvailability();
memory.grantToTenant('acme', 'Plus');

const builder = ArcApplication.createBuilder({
    availability: {
        audienceSource: memory,
        suspensionSource: memory,
        definition: {
            blocks: { Paid: availableFor('Plus', 'Admin') },
            scopes: [{ namespace: 'Fleet.Billing', gate: availableWith('Paid') }]
        }
    }
});
```

`AudienceSource.grants({ tenant, user })` says which audiences the caller holds, and `SuspensionSource.suspended()` which paths an operator switched off. Both can be async, and either can also implement `ChangeSource.onChanged` so open observers decide again at once. If a source throws, the decision cannot be made: the caller gets 503 with `isRetryable`, never a denial.

## Gate a part

```ts
@available.audience('Plus')
@command()
class DockVessel { handle() { /* ... */ } }
```

| Declaration | The gate opens when |
| --- | --- |
| `@available.audience('Plus', 'Admin')` | the caller holds any of the audiences |
| `@available.not('Trial')` | the caller does not hold the audience |
| `@available.block('Paid')` | the named block of the definition holds |
| `@available.when('arguments.vesselId', 'equal', 'v1')` | the condition over the context holds (`tenant`, `identity`, `arguments`, or a value from `definition.values`) |

Stacked declarations all have to hold. Without decorators, set `availability: availableFor('Plus')` on `defineCommand` or `defineQuery`. A `scope` gates every part whose namespace is or starts with the namespace. Only an available outcome opens a gate: an unknown, such as a missing value, denies exactly as unavailable does. A suspended path closes every part below it first, whatever the gates say.

A refused part answers 403 with `isAuthorized: false` and `authorizationFailureReason` `NotAvailable` or `Suspended`.

## What clients see

`GET /.cratis/availability` is an observable query that lists what is not available to the caller (`name`, `module`, `feature`, `slice`, `reason`) and sends it again when it changes. `?part=<name>&arguments=<json>` asks about one part.

Clients also navigate the structure as a tree: a module, feature, sub-feature or slice is available when at least one part below it is. For that they need to know which parts sit below which level, so write the tree next to your generated proxies:

```ts
import { writeFileSync } from 'node:fs';

const application = await builder.build();
writeFileSync('frontend/src/generated/availability.ts', application.server.availability!.tree());
```

```ts
export const availability = {
    Fleet: {
        Vessels: { Dock: { DockVessel: 'Fleet.Vessels.Dock.DockVessel' } }
    }
} as const;
```

The levels come from the part's namespace after the leading segments skipped for routes (`generatedApis.segmentsToSkipForRoute`, or `availability.segmentsToSkip`). `isAvailable` and `reason` are members of every node on the client, so a level or part cannot be named like that; generating the tree stops and says which. React clients pass the tree to `useAvailability`.

## The manifest

`decideManifestPart(decodeManifest(document), name, context)` decides a part of the shared `cratis-availability-manifest` (version 1), which is what the shared vectors of Cratis/Arc run in `availability/for_manifest`.
