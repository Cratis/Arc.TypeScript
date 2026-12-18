---
title: Migrating role declarations
description: Update existing RoleDeclaration object literals for the required systemOwner field.
---

<!-- Copyright (c) Cratis. All rights reserved. -->
<!-- Licensed under the MIT license. See LICENSE file in the project root for full license information. -->

## Keep existing roles as ordinary roles

`RoleDeclaration` now requires a `systemOwner` field. Add `systemOwner: false` to each existing
`RoleDeclaration` object literal to keep its behavior unchanged. Alternatively, replace the literal
with a call to `defineRole` from `@cratis/arc.core`, passing the same role name and options. It sets
`systemOwner` to `false` by default.

See [Role declarations](../introspection/authorization.md) for the declaration options.
