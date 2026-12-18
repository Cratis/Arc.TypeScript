---
title: ARCCHR0041 — Write to a Chronicle-backed read model
description: Fix ARCCHR0041 in Arc TypeScript by appending an event instead of writing a Chronicle-backed read model through its MongoDB collection.
---

A Chronicle-backed read model is owned by its projection or reducer. Application code reads it
and returns events; it does not change it. A direct write bypasses the events that explain the
state and is overwritten the next time the model is replayed.

This type-checked rule warns when a write operation is called on a MongoDB driver collection whose
model type is a Chronicle-backed class. It recognizes both the `mongodb` `Collection<T>` and the
`native` collection of an `@cratis/arc.mongodb` `MongoCollection<T>`:

```ts
// Instead of: await orders.native.insertOne(orders.codec.serialize(order));
return new OrderPlaced(order.id);
```

Reported operations: `insertOne`, `insertMany`, `updateOne`, `updateMany`, `replaceOne`, `deleteOne`,
`deleteMany`, `findOneAndUpdate`, `findOneAndReplace`, `findOneAndDelete`, `bulkWrite`, `drop` and `rename`.
Reads such as `find`, `findOne`, `countDocuments` and `aggregate` are not reported.

A class is Chronicle-backed when it, or one of its members, carries a decorator imported from
`@cratis/chronicle`, `@cratis/chronicle/readModels`, `@cratis/chronicle/projections` or
`@cratis/chronicle/reducers`: `readModel`, `projection`, `reducer`, `passive` or a model-bound
projection decorator such as `fromEvent`, `setFrom`, `join` or `childrenFrom`. `nested` alone does not
make a class backed: it marks a child object of a model that its other decorators back.

A class is also Chronicle-backed when a projection or reducer on another class in the same program
names it as its read model:

```ts
@projection('order-summary', OrderSummary)
class OrderSummaryProjection { /* ... */ }

@projection()
class OrderTotalsProjection implements IProjectionFor<OrderTotals> { /* ... */ }

@reducer('order-history', undefined, OrderHistory)
class OrderHistoryReducer { /* ... */ }
```

A model that Chronicle does not back, and an untyped `Collection<Document>`, are not reported.

The rule is a guardrail on statically visible calls, not a security boundary. It does not follow a
collection copied into an untyped variable, a collection resolved by a name known only at runtime,
a reducer that names its model only through the return type of its handlers, a projection or reducer
outside the linted program, raw commands such as `db.command(...)`, or Drizzle tables.

The rule matches the .NET analyzer, with these differences:

- It also reports `drop` and `rename`, which the TypeScript driver exposes on the collection. In .NET,
  dropping a collection is an `IMongoDatabase` operation, which the analyzer does not report.
- A reducer counts as backing a model only when the model is passed to `@reducer(...)`. The .NET
  analyzer reads it from `IReducerFor<T>`, which has no TypeScript counterpart. The rule is enabled as a warning
only in `recommended-type-checked`; raise it with `'arc-core/arcchr0041': 'error'`.

This is an analog of the .NET
[ARCCHR0041](https://www.cratis.io/arc/backend/csharp/chronicle/code-analysis/arcchr0041/) warning.
See also [Writing documents](../mongodb/getting-started.md#write-documents).
