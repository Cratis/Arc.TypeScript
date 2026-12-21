---
title: Identity details schema
description: Discover the JSON Schema for Arc TypeScript application identity details through GET /.cratis/identity-details/schema and provider type metadata.
---

A frontend or tool that shows identity details from another language cannot import your `detailsType` class. It can read its schema instead. `GET /.cratis/identity-details/schema` returns the JSON Schema of the `details` object that [`/.cratis/me`](../identity/index.md) returns. The schema comes from the identity details provider:

| Configuration | Response |
| --- | --- |
| A provider with `detailsType` | JSON Schema derived from the class's `@field` declarations |
| A provider with a Zod `schema` | That schema converted to JSON Schema |
| No identity details provider | `{}` |

For a `detailsType` with one `@field(String) greeting` field:

```json
{"$schema":"https://json-schema.org/draft/2020-12/schema","type":"object","properties":{"greeting":{"type":"string"}},"required":["greeting"],"additionalProperties":false}
```

The endpoint follows the shared [discovery access policy](index.md#production-access): anonymous in Development, authenticated elsewhere by default. It describes the shape only, never a user's data.

## Read the schema from another language

Any HTTP client can read the schema. In a Development host, no credentials are needed:

```bash
curl http://127.0.0.1:3000/.cratis/identity-details/schema
```

The same call in Python, using only the standard library:

```python
import json
import urllib.request

with urllib.request.urlopen("http://127.0.0.1:3000/.cratis/identity-details/schema") as response:
    schema = json.load(response)

for name, definition in schema.get("properties", {}).items():
    required = "required" if name in schema.get("required", []) else "optional"
    print(name, definition.get("type"), required)
```

With the `greeting` example above this prints `greeting string required`. A tool can use the schema to generate a type, build a form, or check the `details` object of a `/.cratis/me` response. Fetch the schema once at build time or startup. It changes only when the application's identity details type changes.

Outside Development, send whatever your configured authentication handler accepts, for example an `Authorization` header. If the application sets `introspection.roles`, the caller needs one of them.

## Responses

| Status | When | Body |
| --- | --- | --- |
| 200 | The caller is allowed | The schema, or `{}` when there is no provider |
| 401 | Authentication is required and the caller is not authenticated | `{"error":"Unauthorized"}` |
| 403 | `introspection.roles` is set and the caller has none of them | `{"error":"Forbidden"}` |
| 405 | The method is not GET | No body, with `Allow: GET` |

Every discovery response carries `Cache-Control: no-store`, so do not rely on an HTTP cache. An empty `{}` means the application declared no identity details provider. It is not an error, so handle it as "no schema".

Setting `introspection.enabled` to `false` does not unmap this endpoint. It stays under the access policy above. When the host has no way to authenticate outside Development, Arc leaves the route unmapped and the request falls through to the host, which normally answers 404.

## Related

- [Identity](../identity/index.md)
- [Introspection](index.md)
