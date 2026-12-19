---
title: Testing observable queries
description: Test live Arc TypeScript queries with ObservableQueryScenario, collecting emissions within a deadline and distinguishing completion from rejection.
---

`ObservableQueryScenario` opens a live query through the real observable pipeline and collects what it emits, within a deadline you set.

## Why it runs the real pipeline

A live query is more than the function you decorated. Arc authorizes the subscription, binds arguments, opens the source, and wraps each value in a result envelope. A spec that calls the `@query` method directly skips all of that, so it cannot tell you that an unauthorized caller is refused or that arguments arrive in the shape the client sends. The scenario opens the query through the application's server, as a subscriber would, and does not start an HTTP listener or a WebSocket. It does not prove the transport or a browser client. Emissions are wire-shaped by default, so a concept value arrives as its primitive. `withSerializationRoundTrip(false)` skips only the JSON step.

## Collect emissions

The [Tasks sample spec](https://github.com/Cratis/Arc.TypeScript/blob/main/Samples/Tasks/Features/Tasks/Listing/for_TaskItem/when_collecting/with_current_value.ts) registers a task and collects the current value:

```typescript
import { given } from '@cratis/arc.testing';
import { TaskId } from '../../../TaskId.js';
import { TaskTitle } from '../../../TaskTitle.js';
import { a_task_listing } from '../given/a_task_listing.js';

describe('when collecting the current tasks emission', given(a_task_listing, context => {
    let result: Awaited<ReturnType<typeof context.observable.collect>>;
    beforeEach(async () => {
        context.tasks.register(TaskId.create(), new TaskTitle('Review changes'));
        result = await context.observable.collect(1, 1_000);
    });
    afterAll(async () => { await context.query.dispose(); await context.observable.dispose(); });
    it('should receive the wire-shaped current value', () => {
        result.emissions.should.have.lengthOf(1);
        String(result.emissions[0]?.data?.[0]?.title).should.equal('Review changes');
    });
}));
```

The `a_task_listing` context is shown on [Testing queries](queries.md#perform-a-query-with-paging-and-sorting).

## collect()

`collect(count, timeoutMs = 5000, arguments = {}, options?)` waits for up to `count` emissions, or fails at the deadline, which also covers opening the subscription. The scenario closes its subscription in every case, including a timeout.

| Result field | Meaning |
| --- | --- |
| `emissions` | The query results received, wire-shaped |
| `completed` | `true` only when a finite stream completed before reaching `count` |
| `rejection` | The query result when opening was rejected, such as a failed authorization or validation |

A rejection is reported in `rejection` with `completed: false`, not as an emission. Always assert the expected emission count.

`collect` throws an `Error` before it starts if `count` or `timeoutMs` is not a positive integer. It also throws `Unregistered observable Arc query: <Model>.<method>` when the method is not an observable query on that read model.

## Several emissions

Ask for as many emissions as the spec needs. `collect` returns as soon as it has them. The Showcase ticker spec feeds two ticks into the source, then collects both:

```typescript
result = await context.observable.collect(2, 1_000);

result.emissions.should.have.lengthOf(2);
result.emissions.map(emission => emission.data?.tick).should.deep.equal([1, 2]);  // the sample query adds 1 to each source value
```

Each `collect` call opens a new subscription and closes it when it returns. `emissions` keeps them in arrival order, so assert on the sequence, not only the count.

## A finite stream

When the source completes before `count` emissions, `collect` returns what it has and sets `completed` to `true`. That distinguishes a short stream from one that reached your limit:

```typescript
@readModel()
class FiniteItem {
    @query({ observable: true })
    static async *observe(): AsyncGenerator<number> { yield 1; }
}

const scenario = ObservableQueryScenario.for<number>(FiniteItem, 'observe');
const result = await scenario.collect(2, 100);

result.completed.should.equal(true);
result.emissions.should.have.lengthOf(1);
```

## A timeout

If the query does not produce `count` emissions before `timeoutMs`, `collect` rejects with an `Error` whose message starts `Timed out waiting for`. It does not return a partial result. The deadline starts before the application is built, so a slow start counts against it. The subscription is still closed, so a spec that expects the timeout can catch the error and assert on it:

```typescript
let failure: unknown;
try { await scenario.collect(1, 30); } catch (error) { failure = error; }

(failure as Error).message.should.contain('Timed out waiting');
```

Keep the deadline short for a source that should stay silent, and generous for a first call that builds the application.

## A rejected subscription

A query that fails authorization at opening does not throw and does not emit. This spec uses an `@authorize()` query with no principal:

```typescript
const result = await scenario.collect(1, 100);

result.rejection!.isAuthorized.should.equal(false);
result.emissions.should.have.lengthOf(0);
```

Set the caller with `withContext({ principal, tenantId })` before `collect`. It applies to later subscriptions on that scenario.

## Related

- [Observable queries](../queries/observable-queries.md)
- [Testing](index.md)
