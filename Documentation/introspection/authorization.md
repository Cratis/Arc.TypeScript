---
title: Authorization introspection
description: Read the roles an Arc TypeScript application declares and what its commands and queries require through GET /.cratis/authorization.
---

A tool that lists who may do what in a product, such as an operator console or an access-control service, needs the roles the product declares and the roles each operation names. `GET /.cratis/authorization` answers both. The shape is the same as Arc on .NET, Python, Go and Elixir answer.

```json
{
  "roles": [
    { "name": "Maintainer", "description": "Runs the workspace", "carries": ["Reader"], "operatorOnly": false, "systemOwner": false },
    { "name": "Reader", "description": "", "carries": [], "operatorOnly": false, "systemOwner": false }
  ],
  "operations": [
    { "kind": "Command", "name": "Workspaces.Rename", "roles": ["Maintainer"], "policies": [], "scopes": [], "allowsAnonymous": false }
  ]
}
```

| Field | Meaning |
| --- | --- |
| `roles` | The declared roles and every role an operation names, ordered by name; a role nobody declared has an empty description |
| `roles[].carries` | The roles a holder of the role also holds |
| `roles[].operatorOnly` | Whether only the operator of the product may assign the role |
| `roles[].systemOwner` | Whether the role is for the organization that owns the solution: surfaced and assignable only in the system owner tenant |
| `operations` | The commands and queries, ordered by kind and name; the built-in endpoints are left out |
| `operations[].roles`, `policies` | What the operation names; `scopes` is always empty in Arc.TypeScript |
| `operations[].allowsAnonymous` | Whether callers that are not signed in are allowed |

The endpoint is a discovery endpoint: it is open or closed the way [commands](commands.md) is, and `introspection.enabled: false` removes it.

## Declare a role

A role is its name. Declare it as well when you want to say what it is for. Either as a class that extends `Role`, whose name is the claim value unless `roleName` says otherwise, or as a value:

```typescript
import { defineRole, Role, roles } from '@cratis/arc.core';

class Maintainer extends Role {
    static description = 'Runs the workspace';
    static carries = ['Reader'];
}

const reader = defineRole('Reader', { description: 'Reads the workspace' });

@roles(Maintainer, reader)
class Rename { /* ... */ }
```

A role for the organization that owns the solution, such as its support staff, is a system owner role. Extend `SystemOwnerRole` or call `defineSystemOwnerRole('Support', { description: '...' })`. It is surfaced and assignable only in the system owner tenant, and a holder there holds it in every tenant they enter. It is not `operatorOnly`, which says who may assign a role rather than where.

The manifest lists roles declared in this application's `roles` option and roles used by its operations. Using a role class or a value from `defineRole` in `@roles` includes its metadata. Using only a string names the role without declaring metadata. To include metadata for a role used only by name, or to include a role that no operation names, pass the declaration in the application's `roles` option.

Conflicting declarations of the same role are rejected within one application. Two applications in the same process can declare the same role differently.
