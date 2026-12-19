// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import { dirname, join, relative } from 'node:path';
import { includeRouteName, routeFor, wireName } from '@cratis/arc.core';
import type { SourceAnalysis } from './SourceAnalysis.js';
import type { SourceModel } from './SourceModel.js';
import type { SourceType } from './SourceType.js';
import type { SourceField } from './SourceField.js';
import type { SourceOperation } from './SourceOperation.js';
import { renderSourceQuery } from './renderSourceQuery.js';
import { renderCommand } from './renderSourceCommand.js';
import type { RecordedRule } from './RecordedRule.js';

export interface SourceRenderOptions {
    readonly segmentsToSkip?: number;
    readonly apiPrefix?: string;
    readonly skipCommandNameInRoute?: boolean;
    readonly skipQueryNameInRoute?: boolean;
    readonly useProxyFileSuffix?: boolean;
    readonly jsImportSpecifiers?: boolean;
    readonly recordedRules?: ReadonlyMap<string, readonly RecordedRule[]>;
    readonly onDiagnostic?: (message: string) => void;
    readonly emitInterfaces?: boolean;
    /** Omit the `@cratis/arc.react` import and the static `use*` hooks from generated commands and queries. */
    readonly skipReactHooks?: boolean;
}
const notice = `/*---------------------------------------------------------------------------------------------
 *  **DO NOT EDIT** - This file is an automatically generated file.
 *--------------------------------------------------------------------------------------------*/\n\n`;
const quote = (value: string): string => `'${value.replaceAll('\\', '\\\\').replaceAll("'", "\\'").replaceAll('\n', '\\n')}'`;
export { quote };
export const queryClassName = (name: string): string => name[0]!.toUpperCase() + name.slice(1);
export function filename(name: string, namespace: string, options: SourceRenderOptions): string {
    const segments = namespace.split('.').filter(Boolean).slice(options.segmentsToSkip ?? 0);
    if (segments.some(segment => !/^[A-Za-z][A-Za-z0-9_]*$/.test(segment)) || !/^[A-Za-z][A-Za-z0-9_]*$/.test(name))
        throw new Error(`Unsafe generated name ${namespace}.${name}`);
    return join(...segments, `${name}${options.useProxyFileSuffix ? '.proxy' : ''}.ts`);
}
function moduleFor(source: string, target: string, jsImportSpecifiers = false): string {
    let location = relative(dirname(source), target).replaceAll('\\', '/').replace(/\.ts$/, '');
    if (!location.startsWith('.')) location = './' + location;
    return location + (jsImportSpecifiers ? '.js' : '');
}
/** A namespace-less model reference resolves only when exactly one generated model carries that name. */
function uniqueDestination(model: string, destinations: ReadonlyMap<string, string>): string | undefined {
    const matches = [...destinations].filter(([key]) => key === model || key.endsWith(`.${model}`));
    return matches.length === 1 ? matches[0]![1] : undefined;
}
function destinationFor(type: SourceType & { model: string }, destinations: ReadonlyMap<string, string>): string {
    const key = type.modelKey ?? type.model;
    const destination = destinations.get(key) ?? (type.modelKey ? undefined : uniqueDestination(type.model, destinations));
    if (!destination) throw new Error(`Missing generated model ${key}`);
    return destination;
}
function modelImport(type: SourceType & { model: string }, source: string, destination: string, options: SourceRenderOptions): string {
    const keyword = options.emitInterfaces ? 'type ' : '';
    const name = type.alias ? `${type.model} as ${type.alias}` : type.model;
    return `import ${keyword}{ ${name} } from '${moduleFor(source, destination, options.jsImportSpecifiers)}';`;
}
const hasModel = (type: SourceType): type is SourceType & { model: string } => Boolean(type.model);
export function typeImports(type: SourceType, source: string, destinations: ReadonlyMap<string, string>, options: SourceRenderOptions = {}): string[] {
    if (type.package) return [`import { ${type.text.replace(/\[\]$/, '')} } from '${type.package}';`];
    if (!hasModel(type)) return [];
    const destination = destinationFor(type, destinations);
    return source === destination ? [] : [modelImport(type, source, destination, options)];
}
const modelKeyOf = (type: SourceType & { model: string }): string => type.modelKey ?? type.model;
/** Model names each imported model key is known by; a name with two keys collides. */
function keysByName(types: readonly SourceType[], isImported: (type: SourceType) => type is SourceType & { model: string }) {
    const names = new Map<string, Set<string>>();
    for (const type of types.filter(isImported)) {
        const keys = names.get(type.model) ?? new Set<string>();
        keys.add(modelKeyOf(type));
        names.set(type.model, keys);
    }
    return names;
}
function freeAlias(base: string, used: ReadonlySet<string>, names: ReadonlyMap<string, unknown>): string {
    let alias = base;
    for (let suffix = 2; used.has(alias) || [...names.keys()].includes(alias); suffix++) alias = `${base}_${suffix}`;
    return alias;
}
function retextFor(type: SourceType, alias: string): string {
    if (type.text === type.model) return alias;
    return type.text === `${type.model}[]` ? `${alias}[]` : type.text;
}
const withAlias = (type: SourceType, alias: string): SourceType =>
    ({ ...type, alias, text: retextFor(type, alias), constructor: type.constructor === type.model ? alias : type.constructor });
/** Give colliding model imports stable, file-local names and update both type and runtime references. */
export function aliasTypes(types: readonly SourceType[], source: string, destinations: ReadonlyMap<string, string>, owner: string): SourceType[] {
    const isImported = (type: SourceType): type is SourceType & { model: string } =>
        hasModel(type) && destinations.get(modelKeyOf(type)) !== source;
    const names = keysByName(types, isImported);
    const collides = (type: SourceType & { model: string }): boolean => (names.get(type.model)?.size ?? 0) >= 2 || type.model === owner;
    const used = new Set([owner, ...types.filter(type => type.package).map(type => type.text)]);
    const aliases = new Map<string, string>();
    const aliasFor = (key: string): string => {
        if (!aliases.has(key)) {
            const alias = freeAlias(key.replace(/[^A-Za-z0-9_]/g, '_'), used, names);
            aliases.set(key, alias);
            used.add(alias);
        }
        return aliases.get(key)!;
    };
    return types.map(type => isImported(type) && collides(type) ? withAlias(type, aliasFor(modelKeyOf(type))) : type);
}
type ModelFile = { path: string; destinations: ReadonlyMap<string, string>; options: SourceRenderOptions };
const enumValue = (value: string | number): string | number => typeof value === 'string' ? quote(value) : value;
const renderEnum = (model: SourceModel): string =>
    `export enum ${model.name} {\n${model.members!.map(member => `    ${member.name} = ${enumValue(member.value)},`).join('\n')}\n}\n`;
function baseTypeFor(model: SourceModel): SourceType | undefined {
    if (!model.base) return undefined;
    return { text: model.base, constructor: model.base, model: model.basePackage ? undefined : model.base,
        modelKey: model.baseKey, package: model.basePackage, mapped: !!model.basePackage, enumerable: false, nullable: false, void: false };
}
function deprecationFor(model: SourceModel, options: SourceRenderOptions): string {
    if (!model.deprecated) return '';
    const value = model.deprecated.value;
    const underlying = value && !value.includes('*/') ? value : 'value';
    return `/** @deprecated Generated proxies type this concept as its underlying ${underlying}; this empty ${options.emitInterfaces ? 'interface' : 'class'} is no longer referenced and will be removed in the next major release (${removalRecord}). */\n`;
}
const importBlock = (imports: readonly string[]): string => `${imports.join('\n')}${imports.length ? '\n\n' : ''}`;
const extendsClause = (model: SourceModel): string => model.base ? ` extends ${model.base}` : '';
const nullableSuffix = (field: SourceField): string => field.nullable ? ' | null' : '';
const fieldImports = (model: SourceModel, { path, destinations, options }: ModelFile): string[] =>
    model.fields.flatMap(field => typeImports(field.type, path, destinations, options));
const baseImports = (model: SourceModel, baseType: SourceType | undefined, { path, destinations, options }: ModelFile): string[] =>
    model.base ? typeImports(baseType!, path, destinations, options) : [];
function renderInterface(model: SourceModel, baseType: SourceType | undefined, file: ModelFile, deprecation: string): string {
    const imports = [...new Set(fieldImports(model, file).concat(baseImports(model, baseType, file)))].sort();
    const fields = model.fields.map(field => `    ${wireName(field.name)}${field.optional ? '?' : ''}: ${field.type.text}${nullableSuffix(field)};`).join('\n');
    return `${importBlock(imports)}${deprecation}export interface ${model.name}${extendsClause(model)} {\n${fields}\n}\n`;
}
const isFundamentalsImport = (line: string): boolean => line.includes("from '@cratis/fundamentals'");
function fundamentalsFor(model: SourceModel, file: ModelFile): Set<string> {
    const imported = fieldImports(model, file).filter(isFundamentalsImport).flatMap(line => line.match(/import \{ (.*?) \}/)?.[1]?.split(', ') ?? []);
    return new Set([...imported, ...(model.fields.length ? ['field'] : []), ...(model.derivedTypeId ? ['derivedType'] : [])]);
}
const classField = (field: SourceField): string =>
    `    @field(${field.type.constructor}${field.type.enumerable ? ', true' : ''})\n    ${wireName(field.name)}${field.optional ? '?' : '!'}: ${field.type.text}${nullableSuffix(field)};`;
function renderClass(model: SourceModel, baseType: SourceType | undefined, file: ModelFile, deprecation: string): string {
    const imports = [...new Set([...fieldImports(model, file), ...baseImports(model, baseType, file)])].sort()
        .filter(line => !isFundamentalsImport(line));
    const fundamentals = fundamentalsFor(model, file);
    if (fundamentals.size) imports.unshift(`import { ${[...fundamentals].sort().join(', ')} } from '@cratis/fundamentals';`);
    const fields = model.fields.map(classField).join('\n\n');
    const derivedType = model.derivedTypeId ? `@derivedType(${quote(model.derivedTypeId)})\n` : '';
    return `${importBlock(imports)}${deprecation}${derivedType}export class ${model.name}${extendsClause(model)} {${fields ? `\n${fields}\n` : '\n'}}\n`;
}
export function renderModel(model: SourceModel, path: string, destinations: ReadonlyMap<string, string>, options: SourceRenderOptions = {}): string {
    if (model.kind === 'enum') return renderEnum(model);
    const base = baseTypeFor(model);
    const types = aliasTypes([...model.fields.map(field => field.type), ...(base ? [base] : [])], path, destinations, model.name);
    model = { ...model, fields: model.fields.map((field, index) => ({ ...field, type: types[index]! })), base: base && types.at(-1)!.text };
    const baseType = base && types.at(-1);
    const file = { path, destinations, options };
    const deprecation = deprecationFor(model, options);
    return options.emitInterfaces ? renderInterface(model, baseType, file, deprecation) : renderClass(model, baseType, file, deprecation);
}
const removalRecord = 'https://github.com/Cratis/Arc.TypeScript/blob/main/decisions/0004-defer-generated-proxy-removals-to-the-next-major-release.md';
const importedNames = /^import\s+(?:type\s+)?\{([^}]*)\}\s+from\s/gm;
const declaredNames = /^(?:export\s+)?(?:abstract\s+)?(?:class|interface|enum)\s+([A-Za-z_$][A-Za-z0-9_$]*)/gm;
/** A mapped type is imported under its export name; refuse a file where anything else already owns that name. */
function checkMappedNames(path: string, text: string, mapped: ReadonlySet<string>): void {
    const names = [...text.matchAll(importedNames)].flatMap(match => match[1]!.split(',').map(part => part.trim().replace(/^type\s+/, '').split(/\s+as\s+/).at(-1)!))
        .concat([...text.matchAll(declaredNames)].map(match => match[1]!));
    for (const name of mapped) {
        if (names.filter(candidate => candidate === name).length > 1)
            throw new Error(`Type mapping export '${name}' collides with another import or declaration named '${name}' in ${path}`);
    }
}
function mappedNames(analysis: SourceAnalysis): Set<string> {
    const types = [...analysis.models.flatMap(model => model.fields.map(field => field.type)),
        ...analysis.operations.flatMap(operation => [operation.result, ...operation.fields.map(field => field.type)])];
    return new Set([...types.filter(type => type.mapped).map(type => type.text.replace(/\[\]$/, '')),
        ...analysis.models.filter(model => model.basePackage).map(model => model.base!)]);
}
const qualifiedName = (model: { namespace: string; name: string }): string => [model.namespace, model.name].filter(Boolean).join('.');
const isCommand = (operation: SourceOperation): boolean => operation.kind === 'command';
/** Lint pragmas generated files need; enums need none. */
function lintHeader(text: string): string {
    if (text.startsWith('export enum ')) return '';
    return `/* eslint-disable sort-imports */\n${text.includes('export interface I') ? '/* eslint-disable @typescript-eslint/no-empty-interface */\n' : ''}`;
}
function routeForOperation(operation: SourceOperation, peers: readonly SourceOperation[], options: SourceRenderOptions): string {
    const segmentsToSkip = options.segmentsToSkip ?? 0;
    const includeName = isCommand(operation) ? !options.skipCommandNameInRoute : !options.skipQueryNameInRoute;
    return routeFor({ namespace: operation.namespace, name: operation.name, path: operation.routeOverride }, options.apiPrefix ?? 'api',
        segmentsToSkip, includeRouteName(operation, peers, segmentsToSkip, includeName));
}
function rulesFor(operation: SourceOperation, analysis: SourceAnalysis, options: SourceRenderOptions): readonly RecordedRule[] {
    const ruleKey = [operation.namespace, operation.owner, ...(isCommand(operation) ? [] : [operation.name])].filter(Boolean).join('.');
    return options.recordedRules?.get(ruleKey) ?? analysis.recordedRules?.get(ruleKey) ?? [];
}
function resultModel(operation: SourceOperation, analysis: SourceAnalysis): SourceModel | undefined {
    const { modelKey, model: name } = operation.result;
    return analysis.models.find(model => modelKey ? qualifiedName(model) === modelKey : model.name === name);
}
function modelDestinations(analysis: SourceAnalysis, options: SourceRenderOptions): Map<string, string> {
    const destinations = new Map<string, string>();
    for (const model of analysis.models) {
        const key = qualifiedName(model);
        if (destinations.has(key)) throw new Error(`Ambiguous model name: ${key}`);
        destinations.set(key, filename(model.name, model.namespace, options));
    }
    return destinations;
}
type OperationRendering = {
    analysis: SourceAnalysis; destinations: ReadonlyMap<string, string>; diagnostic: (message: string) => void; options: SourceRenderOptions;
    commands: readonly SourceOperation[]; queries: readonly SourceOperation[];
};
function renderOperation(operation: SourceOperation, { analysis, destinations, diagnostic, options, commands, queries }: OperationRendering):
    [path: string, text: string] {
    const command = isCommand(operation);
    const path = filename(command ? operation.name : queryClassName(operation.name), operation.namespace, options);
    const route = routeForOperation(operation, command ? commands : queries, options);
    const rules = rulesFor(operation, analysis, options);
    return [path, command ? renderCommand(operation, path, destinations, route, rules, diagnostic, options) :
        renderSourceQuery(operation, path, destinations, route, resultModel(operation, analysis), rules, diagnostic, options)];
}
/** Render analyzer results without importing or executing the application. */
export function renderSource(analysis: SourceAnalysis, options: SourceRenderOptions = {}): ReadonlyMap<string, string> {
    const diagnostic = options.onDiagnostic ?? (message => process.stderr.write(`${message}\n`));
    for (const message of analysis.diagnostics ?? []) diagnostic(message);
    const files = new Map<string, string>();
    const folded = new Set<string>();
    const mapped = mappedNames(analysis);
    const add = (path: string, text: string): void => {
        checkMappedNames(path, text, mapped);
        if (folded.has(path.toLowerCase())) throw new Error(`Generated output collision: ${path}`);
        folded.add(path.toLowerCase());
        files.set(path, notice + lintHeader(text) + '// eslint-disable-next-line header/header\n' + text);
    };
    const destinations = modelDestinations(analysis, options);
    for (const model of analysis.models) {
        const path = destinations.get(qualifiedName(model))!;
        add(path, renderModel(model, path, destinations, options));
    }
    const operations: OperationRendering = {
        analysis, destinations, diagnostic, options,
        commands: analysis.operations.filter(isCommand), queries: analysis.operations.filter(operation => !isCommand(operation))
    };
    for (const operation of analysis.operations) {
        const [path, text] = renderOperation(operation, operations);
        add(path, text);
    }
    return new Map([...files].sort(([first], [second]) => first.localeCompare(second)));
}
