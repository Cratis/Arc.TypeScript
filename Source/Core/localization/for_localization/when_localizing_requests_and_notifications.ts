// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import { expect, it } from 'vitest';
import { z } from 'zod';
import { ArcServer, defineCommand, defineQuery, uiLanguage, ValidationResult, withUiLanguage } from '../../index.js';
import { ArcApplication as FetchArcApplication } from '../../fetch.js';

const localization = { languages: ['en', 'fr', 'fr-CA'], default: 'en' };
const catalog = { en: { 'app.saved': 'Saved', 'app.failed': 'Failed' }, fr: { 'app.saved': 'Enregistré' } };

function rendezvous(): () => Promise<void> {
    let release!: () => void;
    const gate = new Promise<void>(resolve => { release = resolve; });
    let count = 0;
    return () => {
        if (++count === 2) release();
        return gate;
    };
}

it('should isolate overlapping request languages without leaving an ambient language', async () => {
    const wait = rendezvous();
    const server = new ArcServer({ localization, queries: [defineQuery({ name: 'Language', schema: z.object({}),
        perform: async () => {
            const before = uiLanguage();
            await wait();
            return [before, uiLanguage()];
        } })] });
    try {
        const responses = await Promise.all(['fr', 'en'].map(tag => server.handle(new Request('https://arc.test/api/language',
            { headers: { 'Accept-Language': tag } }))));
        expect(responses.map(response => response?.headers.get('Content-Language'))).toEqual(['fr', 'en']);
        expect(await Promise.all(responses.map(async response => (await response!.json()).data))).toEqual([['fr', 'fr'], ['en', 'en']]);
        expect(uiLanguage()).toBe('');
    } finally { await server.dispose(); }
});

it.each([undefined, 'fr-CA'])('should use the request language for a nested query unless explicitly overridden (%s)', async override => {
    const server = new ArcServer({ localization, queries: [
        defineQuery({ name: 'Inner', schema: z.object({}), perform: uiLanguage }),
        defineQuery({ name: 'Outer', schema: z.object({}), perform: async (_, context): Promise<unknown> => {
            const invoke = () => server.performQuery('Inner', {}, context);
            const result = await (override ? withUiLanguage(override, invoke) : invoke());
            return { outer: uiLanguage(), inner: result.data };
        } })
    ] });
    try {
        const response = await server.handle(new Request('https://arc.test/api/outer', { headers: { 'Accept-Language': 'fr' } }));
        expect(response?.status).toBe(200);
        expect((await response!.json()).data).toEqual({ outer: 'fr', inner: override ?? 'fr' });
    } finally { await server.dispose(); }
});

it('should render both recipients using their explicit language outside a request', async () => {
    const wait = rendezvous();
    const builder = FetchArcApplication.createBuilder({ localization }).addCatalog(catalog);
    const app = await builder.build();
    const renderNotification = (id: string, tag: string): Promise<(string | undefined)[]> => withUiLanguage(tag, async () => {
        await wait();
        return [uiLanguage(), app.message(id), app.message('app.failed')];
    });
    try {
        expect(await Promise.all([renderNotification('app.saved', 'en'), renderNotification('app.saved', 'fr-CA')]))
            .toEqual([['en', 'Saved', 'Failed'], ['fr-CA', 'Enregistré', 'Failed']]);
        expect(uiLanguage()).toBe('');
        expect(() => builder.addCatalog(catalog)).toThrow();
    } finally { await app.dispose(); }
});

it.each([true, false])('should only enrich framework feedback and headers when localization is configured (%s)', async localized => {
    const server = new ArcServer({ localization: localized ? localization : undefined,
        queries: [defineQuery({ name: 'Age', schema: z.object({ years: z.number() }), perform: input => input.years })] });
    try {
        const response = await withUiLanguage('en', () => server.handle(new Request('https://arc.test/api/age?years=invalid',
            { headers: { 'Accept-Language': 'fr' } })));
        expect(response?.status).toBe(400);
        expect(response?.headers.get('Content-Language')).toBe(localized ? 'fr' : null);
        expect(response?.headers.get('Vary')).toBe(localized ? 'Accept-Language' : null);
        const finding = { severity: 3, members: [], message: 'Malformed request', reason: 'malformedRequest' };
        expect((await response!.json()).validationResults).toEqual([localized ? {
            ...finding, reasonDetail: 'Arc.ArgumentType', messageArguments: { field: 'years' }
        } : finding]);
    } finally { await server.dispose(); }
});

it('should consume the SSE hint without binding it to the query schema', async () => {
    const server = new ArcServer({ localization, queries: [defineQuery({ name: 'Language', schema: z.object({}), perform: uiLanguage })] });
    try {
        const response = await server.handle(new Request('https://arc.test/api/language?_cratisUiCulture=fr',
            { headers: { Accept: 'text/event-stream', 'Accept-Language': 'en' } }));
        expect(response?.headers.get('Content-Language')).toBe('fr');
        expect((await response!.json()).data).toBe('fr');
    } finally { await server.dispose(); }
});


it.each([true, false])('should only publish safe scalar message arguments on localized hosts (%s)', async localized => {
    const server = new ArcServer({ localization: localized ? localization : undefined,
        commands: [defineCommand({ name: 'Save', schema: z.object({}), handle: () => undefined,
            validate: () => [ValidationResult.error('Rejected', { reasonDetail: 'app.rejected',
                messageArguments: { allowed: false, rate: 1.5, unsafe: Number.MAX_SAFE_INTEGER + 1,
                    infinite: Infinity, model: {} as unknown as string } })] })] });
    try {
        const response = await server.handle(new Request('https://arc.test/api/save', {
            method: 'POST', body: '{}', headers: { 'Content-Type': 'application/json' }
        }));
        expect(response?.status).toBe(400);
        expect((await response!.json()).validationResults[0]).toEqual({
            severity: 3, message: 'Rejected', members: [], reason: 'rule', reasonDetail: 'app.rejected',
            ...(localized && { messageArguments: { allowed: false, rate: 1.5 } })
        });
    } finally { await server.dispose(); }
});
