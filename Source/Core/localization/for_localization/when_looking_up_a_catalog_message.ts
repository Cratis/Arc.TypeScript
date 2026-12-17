// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import { expect, it } from 'vitest';
import { LanguagePolicy } from '../LanguagePolicy.js';
import { MessageCatalogs } from '../MessageCatalog.js';

const lookup = (languageDefault: string, catalog: Record<string, Record<string, string>>, tag: string): string | undefined => {
    const catalogs = new MessageCatalogs();
    catalogs.add(catalog);
    return catalogs.message('app.saved', tag, new LanguagePolicy({ languages: ['en', 'de', 'fr', 'fr-CA'], default: languageDefault }));
};

it.each([
    ['the selected language', 'en', { en: { 'app.saved': 'Saved' }, fr: { 'app.saved': 'Enregistré' } }, 'fr', 'Enregistré'],
    ['a supported parent', 'en', { en: { 'app.saved': 'Saved' }, fr: { 'app.saved': 'Enregistré' } }, 'fr-CA', 'Enregistré'],
    ['English over a regional descendant', 'en', { en: { 'app.saved': 'Saved' }, 'fr-CA': { 'app.saved': 'Enregistré (CA)' } }, 'fr', 'Saved'],
    ['the default over a regional descendant', 'de',
        { en: { 'app.saved': 'Saved' }, de: { 'app.saved': 'Gespeichert' }, 'fr-CA': { 'app.saved': 'Enregistré (CA)' } }, 'fr', 'Gespeichert']
])('should look up %s', (_, languageDefault, catalog, tag, expected) => expect(lookup(languageDefault, catalog, tag)).toBe(expected));

it('should look up the parent of a supported language its alias would send to a regional descendant', () => {
    const catalogs = new MessageCatalogs();
    catalogs.add({ en: { 'app.saved': 'Saved' }, zh: { 'app.saved': '已保存' }, 'zh-Hant-TW': { 'app.saved': '已儲存 (TW)' } });
    const policy = new LanguagePolicy({ languages: ['en', 'zh', 'zh-Hant', 'zh-Hant-TW'], default: 'en', aliases: { 'zh-Hant': 'zh-Hant-TW' } });
    expect(catalogs.message('app.saved', 'zh-Hant', policy)).toBe('已保存');
});
