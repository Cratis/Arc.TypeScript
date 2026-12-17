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
projection decorator such as `fromEvent`, `setFrom`, `join` or `childrenFrom`. A model that Chronicle
does not back, and an untyped `Collection<Document>`, are not reported.

The rule is a guardrail on statically visible calls, not a security boundary. It does not follow a
collection copied into an untyped variable, a collection resolved by a name known only at runtime,
a projection that names its model only through `@projection(id, Model)` or `@reducer(...)` on another
class, raw commands such as `db.command(...)`, or Drizzle tables. The rule is enabled as a warning
only in `recommended-type-checked`; raise it with `'arc-core/arcchr0041': 'error'`.

This is an analog of the .NET
[ARCCHR0041](https://www.cratis.io/arc/backend/csharp/chronicle/code-analysis/arcchr0041/) warning.
See also [Writing documents](../mongodb/getting-started.md#write-documents).
