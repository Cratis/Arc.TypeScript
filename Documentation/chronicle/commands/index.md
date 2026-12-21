---
title: Returning events
description: Return a Chronicle event, a batch of events, or events next to a response from a model-bound command, and know which returned values are appended.
---

A command decides what happened; the integration appends it. Return the event from `handle()`, and Arc appends it only after authorization, validation, and `provide()` have passed.

## Return an event

This excerpt is from the compiled [kernel suite](https://github.com/Cratis/Arc.TypeScript/blob/main/Source/Chronicle/Integration/LiveArtifacts.ts), in the shape you would write it in your application:

```typescript
import { field } from '@cratis/fundamentals';
import { eventType } from '@cratis/chronicle/events';
import { command, key } from '@cratis/arc.core';

@eventType()
export class TaskCreated {
    @field(String) title: string;
    constructor(title: string) { this.title = title; }
}

@command()
export class CreateTask {
    @field(String) @key() id = '';
    @field(String) title = '';

    handle(): TaskCreated {
        return new TaskCreated(this.title);
    }
}
```

With Chronicle [registered](../add-event-sourcing.md), `POST /api/create-task` appends one `TaskCreated` to the event source named by the command's `@key()` field, in the tenant's namespace. The command result carries no `response`, because the event was consumed on the server.

## What is appended

| `handle()` returns | Result |
| --- | --- |
| A registered event | Appended to the command's event source |
| An array of registered events | Appended in one SDK batch |
| An array of ordinary objects | An ordinary response, not events |
| `tuple(event, 'message')` | The event is appended to the command key, and `'message'` is the response |
| `tuple(eventSourceIdResponse(id), event)` | The event is appended to `id`, and `id` is returned to the caller |
| `eventForEventSourceId({ eventSourceId, event, ... })` | Appended to that event source with explicit routing |
| `eventsWithConcurrencyScopes(events, scopes)` | Appended with exact concurrency scopes; see [Concurrency](concurrency.md) |
| `eventsWithSchedules(events, schedules)` | Appended now, with events for Chronicle to append when they are due, in one transaction; see [Schedule an event with the events](#schedule-an-event-with-the-events) |

The integration is a [response value handler](../../commands/response-value-handlers.md): it recognizes registered event instances and branded values, and everything else keeps its ordinary meaning. A command can return Chronicle events together with [command operations](../../commands/operations/index.md) in a `tuple(...)`: the operations run first, and the event batch decides whether they are compensated; see [Events and command operations](transactional-commands.md#events-and-command-operations). An event or operation can't be the command's client response.

The event source, routing decorators, and explicit targets are covered in [Resolving the event source ID](../resolving-event-source-id.md). Everything else an appended event carries, such as its subject, causation, and correlation ID, is listed in [Event metadata](event-metadata.md).

## Low-level definitions

The older `defineChronicleCommand` remains. It takes a client, an event store, a tenant namespace resolver, and `produce()` returning `{ events, response }`, and appends immediately with its own rejection mapping. Use the model-bound path for new commands. Neither route makes the SDK's observer completion synchronous with an append acknowledgment.

## Related

- [Event metadata](event-metadata.md)
- [Transactional commands](transactional-commands.md)
- [Testing Chronicle commands](../../testing/chronicle.md)

## Schedule an event with the events

A command that records a fact and the moment it ends makes two changes that belong together: the event, and the schedule of the
event that ends it. Return both with `eventsWithSchedules(...)` and Arc commits them in one transaction, so a refused event never
leaves a schedule behind and a crash never leaves a fact that never ends:

```ts
handle() {
    return eventsWithSchedules(
        [new TrialGranted(this.days)],
        // The same key replaces the pending end when a trial is granted again.
        [{ key: `trial:${this.id}`, due: endsAt, eventSourceId: this.id, event: new TrialExpired(endsAt.toISOString()) }]);
}
```

Each schedule supplies its own `eventSourceId`. If you omit `eventSourceType`, `eventStreamType`, `eventStreamId`, or `subject`,
Arc uses the [command's default](event-metadata.md#set-command-wide-defaults) for that field. An explicit schedule value wins
for that field. Schedules do not inherit a registered event source definition.

The key names the schedule and is unique in the event sequence. The scheduled event is frozen when the command runs, so it carries
what it needs, and event types with personal or protected data are refused. Everything the append refuses refuses the schedules
too, and everything a schedule refuses refuses the command with a `schedulesRefused` validation result; a key that is being
delivered at that moment is `schedulesDelivering`, which a client may retry. In a nested command chain the schedules commit with
the events of the whole chain. A command that returns schedules must also return an event; schedule on its own with `scheduleAppend`
on the event log. The kernel must be Chronicle 19.245.0 or later.
