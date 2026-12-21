---
title: Run a CommandScenario with node:test
description: Exercise decorated Arc TypeScript commands through CommandScenario with Node.js's built-in test runner, and dispose each scenario after the test.
---

You do not need a runner-specific Arc adapter to exercise a command pipeline. `CommandScenario` is runner-neutral: create it once, execute it in a test, and dispose it with `after` when the test finishes. This example needs a built clone with `@cratis/arc.core`, `@cratis/arc.testing`, and `@cratis/fundamentals` available from the workspace.

## Run the scenario

```typescript title="when_archiving.test.ts"
import { test, after } from 'node:test';
import { command } from '@cratis/arc.core';
import { field } from '@cratis/fundamentals';
import { CommandScenario } from '@cratis/arc.testing';

const archived: string[] = [];
@command()
class ArchiveTask {
    @field(String) id!: string;
    handle(): void { archived.push(this.id); }
}

const scenario = CommandScenario.for(ArchiveTask);
after(async () => { await scenario.dispose(); });

test('when archiving a task, the command pipeline executes its handler', async () => {
    const result = await scenario.execute({ id: 't-1' });
    result.shouldBeSuccessful();
    if (archived.length !== 1 || archived[0] !== 't-1') throw Error('Task was not archived');
});
```

Compile this TypeScript using the standard decorator configuration described in [Decorators](../decorators.md), then run `node --test when_archiving.test.js`. Inside this clone, `yarn check:node-test` executes the same scenario from [`scripts/check-node-test.test.mjs`](https://github.com/Cratis/Arc.TypeScript/blob/main/scripts/check-node-test.test.mjs), with the decorator calls written explicitly for native Node.js execution. It verifies one passing test and uses `after` to dispose the application. It does not start an HTTP server or check transport behavior; use [HTTP scenarios](low-level-definitions.md) for that boundary.

## What to expect when it fails

The `shouldBe...` assertions throw `AssertionError` from `node:assert`. `node:test` reports that as a failed test, and so does any other runner. `@cratis/arc.testing` has no `node:test` adapter and needs none. Its own specs run on Vitest, and the repository's `node:test` check covers the example above. For example, `shouldBeSuccessful()` includes the validation messages, exception messages or authorization failure reason in its error text, so the failing output says why the command did not succeed.

`@cratis/arc.testing` requires Node.js 22 or later.

## Test a denied command

A failure path needs its own scenario when it changes the caller. `withContext` sets defaults that stay on the scenario for every later call, so a principal set in one test would leak into the next. Create the scenario inside the test and dispose it with the test context:

```typescript title="when_archiving_without_the_role.test.ts"
import { test } from 'node:test';
import { command, roles } from '@cratis/arc.core';
import { field } from '@cratis/fundamentals';
import { CommandScenario } from '@cratis/arc.testing';

const archived: string[] = [];

@command()
@roles('Planner')
class ArchiveTask {
    @field(String) id!: string;
    handle(): void { archived.push(this.id); }
}

test('when a viewer archives a task, the command is refused and the handler does not run', async t => {
    const scenario = CommandScenario.for(ArchiveTask);
    t.after(() => scenario.dispose());

    const viewer = { id: 'grace', roles: ['Viewer'], isAuthenticated: true };
    const result = await scenario.withContext({ principal: viewer }).execute({ id: 't-1' });

    result.shouldNotBeAuthorized().shouldNotBeSuccessful();
    if (archived.length !== 0) throw Error('The handler ran for an unauthorized caller');
});
```

The assertions chain because each one returns the result. Without a principal, the same call is also refused. A caller with the `Planner` role passes, and `shouldBeSuccessful()` then holds.

To check validation instead, add the validator class to `CommandScenario.for(Command, Validator)` and assert with `shouldHaveValidationErrorForMember('title')` or `shouldHaveValidationErrorFor('text')`. Use `validate(values)` to run authorization and validation without calling `provide()` or `handle()`.

## What this does not cover

The scenario runs the command pipeline in-process. It does not start an HTTP server, run your authentication handler, or produce status codes. The `principal` you pass stands in for what authentication would have produced. Use [HTTP scenarios](low-level-definitions.md) for those.

For runner-neutral scenario assertions and service registration, continue with [Testing commands](commands.md).
