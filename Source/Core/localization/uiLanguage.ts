// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import { AsyncLocalStorage } from 'node:async_hooks';
import type { ExecutionContext } from '../execution/ExecutionContext.js';
import { requestContext } from '../execution/RequestContextStore.js';

const language = Symbol('uiLanguage');
type LocalizedContext = ExecutionContext & { [language]?: { tag: string; enabled: boolean } };
const explicit = new AsyncLocalStorage<{ readonly context?: ExecutionContext; readonly tag: string }>();

/** Get the language of the current Arc operation or explicitly scoped background work. */
export function uiLanguage(): string {
    return explicitUiLanguage() ?? contextUiLanguage(requestContext.getStore()) ?? '';
}

export function contextUiLanguage(context: LocalizedContext | undefined): string | undefined {
    return context?.[language]?.tag;
}

/** Choose a UI tag for this callback and its async work without mutating the enclosing context. */
export function withUiLanguage<T>(tag: string, callback: () => T): T {
    return explicit.run({ context: requestContext.getStore(), tag }, callback);
}

export function explicitUiLanguage(): string | undefined {
    const selected = explicit.getStore();
    return selected && selected.context === requestContext.getStore() ? selected.tag : undefined;
}

export function localizedExecution(context: ExecutionContext, tag: string | undefined, enabled = tag !== undefined): ExecutionContext {
    const copy: LocalizedContext = { ...context };
    if (tag !== undefined) copy[language] = { tag, enabled };
    else delete copy[language];
    return copy;
}

export function hasLanguageContext(context: LocalizedContext): boolean { return context[language] !== undefined; }
export function hasLocalization(context: LocalizedContext): boolean { return context[language]?.enabled === true; }
