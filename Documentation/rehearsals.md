---
title: Rehearsals
description: Declare rehearsals, stages inside the production deployment, and let an authorized request run in one with its own configuration, an availability preset and its own availability overrides, audited.
---

A Cratis application needs one deployment: production. Some work still needs a stage to try things out on: an integration against a partner's test system with another URL or key, or a set of parts switched on to try them. A **rehearsal** is that stage inside the production deployment. The application declares it, an authorized caller selects it per request, and a request that selects nothing runs in production.

A rehearsal has three facets:

| Facet | In Arc for TypeScript |
| --- | --- |
| Configuration | Values at `rehearsals:<Name>:<key>`, falling back to the production value key by key |
| Availability | A preset of granted audiences and suspended parts, applied on top of production, plus the caller's own overrides |
| Data | With [Chronicle](#data-in-a-rehearsal), its own events in its own event store, and read models read on top of production's through [MongoDB](#data-in-a-rehearsal) |

## Declare a rehearsal

```ts title="rehearsals.ts"
import { ArcServer, availableFor, defineCommand, RehearsalConfiguration } from '@cratis/arc.core';
import { z } from 'zod';

const server = new ArcServer({
    environmentName: 'Development',
    rehearsals: [{ name: 'Staging', description: 'Against the partners\' test systems', grants: ['Preview'], suspends: ['Payments/Settlement'] }],
    availability: { definition: { audiences: [{ name: 'Preview' }] } },
    commands: [defineCommand({ name: 'TryPreview', namespace: 'Fleet.Preview.Try', schema: z.object({}),
        availability: availableFor('Preview'), handle: () => 'tried' })]
});

const configuration = new RehearsalConfiguration({
    PartnerApi: { BaseUrl: 'https://api.partner.com', Timeout: 30 },
    rehearsals: { Staging: { PartnerApi: { BaseUrl: 'https://sandbox.partner.com' } } }
});

try {
    const tryPreview = (headers: Record<string, string>) => server.handle(new Request('http://localhost/api/fleet/preview/try/try-preview',
        { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: '{}' }));
    console.log((await tryPreview({}))?.status, (await tryPreview({ 'x-cratis-rehearsal': 'Staging' }))?.status);
    console.log(configuration.section('PartnerApi', 'Staging'));
} finally { await server.dispose(); }
```

The first request runs in production and is refused with 403, because nobody holds `Preview`. The second runs in `Staging`, whose preset grants `Preview`, and succeeds. The configuration prints `{ BaseUrl: 'https://sandbox.partner.com', Timeout: 30 }`, and the default [audit](#audit) writes one `NonDefaultContextAccepted` line for the request in `Staging`. With the model-bound builder, declare the same rehearsal with `builder.addRehearsal('Staging', { grants: ['Preview'], suspends: ['Payments/Settlement'] })`.

A name starts with a letter, followed by up to 31 letters, digits or dashes. Names are unique without regard to case, and `Production` and `Main` are reserved. A name that breaks these rules fails when the server is created, with `InvalidRehearsal`. `physicalRehearsalName` gives the lowercase form used in physical names, such as a `~staging` suffix.

## Select a rehearsal per request

A request selects a rehearsal with the `x-cratis-rehearsal` header. Without it, the request runs in production. The host decides whether the caller may use the rehearsal:

| Host | Rule |
| --- | --- |
| Development | Accepted directly, so Lens and local tooling can switch freely. The override permission is `widen`. |
| Any other environment | Accepted only when `switching.allowRehearsalSwitching` is on **and** the caller passes the rehearsal's gates. |

The environment is `environmentName`, otherwise `DOTNET_ENVIRONMENT`, `ASPNETCORE_ENVIRONMENT`, then `NODE_ENV`, as for [discovery](introspection/index.md#production-access).

### Gate who may select a rehearsal

Selecting a rehearsal is gated like a command or query: availability first ("is it there for you"), then authorization ("are you allowed"). Declare both on the rehearsal:

```ts title="rehearsal-access.ts"
import { ArcServer, availableFor, InMemoryAvailability } from '@cratis/arc.core';

const grants = new InMemoryAvailability();
grants.grantToUser('tess', 'Rehearsers');
grants.grantToUser('tess', 'Testers');

const server = new ArcServer({
    environmentName: 'Production',
    switching: { allowRehearsalSwitching: true },
    availability: { audienceSource: grants, definition: { audiences: [{ name: 'Rehearsers' }, { name: 'Testers' }, { name: 'Preview' }] } },
    authorizationPolicies: { RehearsalUsers: principal => principal.roles.includes('Tester') || principal.roles.includes('Developer') },
    rehearsals: [{
        name: 'Staging', description: 'Trying changes against live data', grants: ['Preview'], suspends: ['Payments/Settlement'],
        availableFor: availableFor('Rehearsers'),
        authorize: 'RehearsalUsers',
        overrides: { permission: 'narrow', availableFor: availableFor('Testers'), authorize: 'RehearsalUsers' }
    }]
});
await server.dispose();
```

- `availableFor` takes the same gates as `availability` on a command: `availableFor`, `allOf`, `anyOf`, `availableWhen` and `availableWith`. The caller's audiences are those it holds in production, from its tenant, user and system grants. A rehearsal's own `grants` never count, so a rehearsal cannot make itself available. It needs `availability` to be configured.
- `authorize` names a policy registered in `authorizationPolicies`, evaluated like an operation's policy. A policy that is not registered fails when the server is created.
- With only one of them, that one decides; `availableFor` alone still needs an authenticated caller. With neither, nobody may select the rehearsal outside Development.
- With the model-bound builder, pass the same fields to `builder.addRehearsal('Staging', { availableFor, authorize, overrides })`.

A request asking for a rehearsal it may not use is refused, never run in production instead. It answers 403 with the refusal: a command or query adds `refusal` to its result with `isAuthorized: false`, other endpoints answer `{ "refusal": "..." }`, an observable upgrade or SSE stream answers 403, and a hub WebSocket closes with 1008. Arc never reads `x-cratis-branch` from a caller.

| Refusal | Meaning | Who to ask |
| --- | --- | --- |
| `not-available` | The rehearsal is not available to the caller | The operator, who grants the audiences it is available for |
| `forbidden` | The caller does not satisfy the policy, is not authenticated, or the rehearsal declares no gate | The application owner |
| `switching-not-allowed` | `allowRehearsalSwitching` is off | The application owner |
| `undeclared` | The name is invalid, repeated, or not declared | |
| `not-proven` | Behind [`forwardedIdentity`](identity/signed-forwarded-identity.md), no version 3 proof covers the rehearsal | |

### Settings

Everything is off by default. Bind the settings from `Cratis:Arc:Switching`, or set them in code:

| Setting | Default | Meaning |
| --- | --- | --- |
| `AllowRehearsalSwitching` / `allowRehearsalSwitching` | `false` | The application lock: without it, no request runs in a rehearsal outside Development |
| `AllowTenantSwitching` / `allowTenantSwitching` | `false` | Reports tenant selection as `selectable` in `/.cratis/me`; the tenant itself still follows the [tenancy options](tenancy/index.md) |

The role settings `RehearsalRoles`, `OverrideRoles` and `OverridePermission` are removed: the gates on each rehearsal replace them. A configuration that still sets them reports each as an unknown key to the server's `logger`.

To decide in code instead, give `switching.policy` a `SwitchingPolicy` with `accessTo(caller, rehearsal)`, answering a `RehearsalAccess`, and `overridePermissionFor(caller, rehearsal)`. The application lock is still checked first.

Commands, queries and services read the context of the request with `currentRehearsal()`, or `context.rehearsal` on the execution context. It holds the rehearsal (undefined for production), the overrides the request applies and why it was accepted.

### Behind AuthProxy

AuthProxy strips the rehearsal and override headers from callers, confirms a selection against `GET /.cratis/rehearsals/selectable`, and writes `x-cratis-rehearsal` itself. With [`forwardedIdentity`](identity/signed-forwarded-identity.md) configured, Arc verifies AuthProxy's signature and runs a request in a rehearsal only when a version 3 proof covers it, with the overrides and the permission the proof covers. A rehearsal header no proof covers is refused with 403. Without `forwardedIdentity`, Arc cannot tell what AuthProxy wrote from what a caller sent, so it applies the switching policy to every request outside Development.

## Data in a rehearsal

With [`withChronicle`](chronicle/index.md), work in a rehearsal keeps its data apart from production's, as Arc on .NET does:

- **Events.** A command in a rehearsal appends to the rehearsal's event store: the tenant's namespace addressed in the rehearsal, `acme~staging`, so Chronicle records the rehearsal on each event's `EventContext.rehearsal`. A tenant id that holds `~` or `,` cannot name a namespace and fails the work.
- **Registration.** Each declared rehearsal is registered with Chronicle with its merge setting, `chronicle: { allowMerge: true }` (off by default; merging deletes the rehearsal). The default namespace registers at startup, in the background, and any other namespace the first time work runs in it. A failed registration is passed to the server's `logger` and tried again on the next use; it never fails the work.
- **Reactors.** A reactor or reducer delivery, and the commands a reactor returns, run in the rehearsal their events were appended in, for the tenant of the production namespace. `currentRehearsal()` gives the rehearsal, so they resolve its configuration. A rehearsal the application no longer declares still runs as a rehearsal, with production's configuration. Startup opens each declared rehearsal's event store in the default namespace so its reactors run; another namespace's start on its first use.
- **Audit.** Every audited action is also appended to the event log of the tenant's production namespace, with the event types of Arc on .NET (`RehearsalSelectionConfirmed`, `RehearsalSelectionRefused`, `RehearsalRevalidationRefused`, `NonDefaultContextAccepted`, `AvailabilityOverridesUsed`) and the caller as event source, so the trail survives the rehearsal being reset or merged. A failed append is passed to the `logger` and never fails the request.

Read models come from Chronicle's physical naming. Chronicle keeps the rehearsal `Staging`'s read models next to production's, in `{collection}~staging` of the read-model database, and what the rehearsal removed as tombstones in the rehearsal's own event store database, `{database}+es+{namespace}~staging`, collection `branch-tombstones`. A `MongoCollection` from [`withMongoDB`](mongodb/index.md), and `MongoReadModels`, read in a rehearsal by one aggregation: production's documents less those the rehearsal removed, unioned with the rehearsal's, keeping the rehearsal's version of each, then the query's filter, sort, skip and limit. Observations also watch the rehearsal's collection and its tombstones.

The tombstones database is `{database}+es+{namespace}` by default. With `databaseNameResolver`, or with `MongoReadModels`, give `eventStoreDatabaseNameResolver`; a read in a rehearsal without either fails rather than show what the rehearsal removed. Production reads are unchanged.

Limits:

- Branches are not implemented: there is no branch API, and no overlay for a branch or its fork point.
- The Drizzle SQL integration reads production in a rehearsal. Overlaying a Drizzle query needs a per-request table substitution and a tombstone read from another database, which it does not have.
- `MongoDBWatcher` joins re-read on changes to production's and the rehearsal's collections, not on a removal recorded only in the tombstones.
- Commands that read read models through Chronicle's own `readModels` API read what the Chronicle client returns for the rehearsal's event store.

## Configuration per rehearsal

`RehearsalConfiguration` reads application settings, such as a parsed `appsettings.json`. A value at `rehearsals:<Name>:<key>` replaces the production value at `<key>`; every key the rehearsal leaves out keeps the production value. Keys and names match without regard to case, and arrays are replaced as a whole.

- `section('PartnerApi:BaseUrl', rehearsal)` reads one value or section as a rehearsal sees it.
- `for(rehearsal)` gives all settings as the rehearsal sees them.
- `gaps(sections, rehearsals)` lists the sections each rehearsal leaves to production. Log it at startup to see which integrations run against production values in a rehearsal.

`RehearsalInstances` keeps one instance per rehearsal, such as a client for a partner's test system, created on first use. `instances.current` gives the instance of the rehearsal the current request runs in, `instances.for(name)` gives any, and disposing it disposes every instance it created.

## Availability preset and overrides

A request in a rehearsal decides [availability](availability.md) in layers:

1. Suspensions: an operator's suspension and the parts the preset `suspends`. Nothing overrides a suspension.
2. The caller's overrides, for the request only. A part path switched off is refused with `NotAvailable`. A part path switched on is available, whatever its gates say. Off wins over on, and a path covers everything beneath it.
3. The gates, over the audiences the caller holds, plus those the preset `grants`, plus the audiences the overrides switch on, minus those they switch off.

A preset grants, and overrides switch, only the audiences the application declares in `availability.definition.audiences`.

The overrides travel in `x-cratis-availability-overrides` as `v1.<manifestVersion>.<bits>`. `GET /.cratis/availability/model` gives the ordered `entries` the bits are indexed against and their `manifestVersion`. The entries are the declared audiences sorted ordinally and prefixed `audience:`, then every module, feature and slice path sorted ordinally and prefixed `part:`. The version is the first 16 lowercase hex characters of SHA-256 over the entries joined with `\n`. Each entry gets two bits, least significant first: `00` none, `01` on, `10` off, `11` reserved. The bytes are base64url without padding, and trailing zero bytes may be left out. `encodeAvailabilityOverrides(manifest, switches)` and `decodeAvailabilityOverrides(text, manifest)` implement the encoding. The encoding is shared with every Arc implementation: the entries `audience:Plus`, `audience:Preview`, `part:Fleet` and `part:Fleet/Billing` have the version `69cd5d8b63aa83f5`, and Plus on with Fleet/Billing off is `v1.69cd5d8b63aa83f5.gQ`.

Outside Development, overrides apply only inside a rehearsal that declares `overrides`, for callers who pass its gates: the audiences of its `availableFor`, evaluated as in production, and its `authorize` policy. Production always runs as declared, and a rehearsal without `overrides` runs as declared too. The permission comes from the rehearsal, or from a version 3 proof behind AuthProxy, never from a caller's `x-cratis-availability-override-permission` header.

The permission limits the overrides: `none` drops them, `narrow` keeps only what they switch off, and `widen` keeps everything. Overrides of another manifest version, with a reserved value, or malformed in any way are dropped and passed to the server's `logger`; the request still runs. Overrides are never stored on the server.

## Discovery

| Route | Answer |
| --- | --- |
| `GET /.cratis/me` | The identity, plus `rehearsal` (the current name or `null`) and `switching`: `{ tenant, rehearsal, user, overrides }`. `tenant`, `rehearsal` and `user` are `selectable`, `fixed` or `not-allowed`; `overrides` is the permission inside the current rehearsal. In Development everything is selectable and the permission is `widen`; elsewhere `user` is always `fixed` and `overrides` is `none` in production. |
| `GET /.cratis/rehearsals` | The declared rehearsals: `[{ name, description, grants, suspends, access }]`, where `access` is `selectable`, `not-available` or `forbidden` for the caller. A discovery endpoint: anonymous in Development, authenticated elsewhere. |
| `GET /.cratis/availability/model` | When availability is configured: `overrides` (what the request's overrides switch), the declared `audiences`, `manifestVersion` and `entries`. A discovery endpoint. |
| `GET /.cratis/rehearsals/selectable?purpose=select\|revalidate&rehearsal=<Name>` | For AuthProxy: `{ "rehearsals": [...], "overridePermission": "none\|narrow\|widen" }` for the authenticated caller, listing only the rehearsals it may select. `overridePermission` is the caller's permission inside the named rehearsal; when the caller may not select it, the answer adds `refusal`. Mapped only when `allowRehearsalSwitching` is on. Another `purpose` answers 400. |

## Audit

Arc audits switching through the `Audit` given as `audit`. The default, `LoggingAudit`, writes one JSON line per action to `console.info`, in the `audit` category with the action as its event id, and adds a `cratis.audit` event to the active OpenTelemetry span. Give `LoggingAudit` another writer, or your own `Audit`, to send records elsewhere. A failure to record is passed to the server's `logger` and never fails the request.

| Action | Event id | Recorded when |
| --- | --- | --- |
| `RehearsalSelectionConfirmed` | 9100 | `selectable?purpose=select` confirms the named rehearsal |
| `RehearsalSelectionRefused` | 9101 | `selectable?purpose=select` does not confirm it, or a request asking for a rehearsal is refused; the record carries the `refusal` |
| `RehearsalRevalidationRefused` | 9102 | `selectable?purpose=revalidate` no longer confirms it; the record carries the `refusal` |
| `NonDefaultContextAccepted` | 9106 | A request runs in a rehearsal, in Development or through the policy |
| `AvailabilityOverridesUsed` | 9107 | A request applies overrides |

Only a valid rehearsal name is written to a record. The tenant selection actions 9103 to 9105 are part of the shared contract; Arc for TypeScript records none of them, because tenant selection is confirmed by AuthProxy. The request span carries `cratis.rehearsal` when the request runs in a rehearsal, `cratis.selection.elevated`, and `cratis.tenant` once the tenant is resolved.
