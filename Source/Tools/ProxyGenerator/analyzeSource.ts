// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import { dirname, relative, resolve, sep } from 'node:path';
import { ClientOperationKind, discoveryFiles } from '@cratis/arc.core';
import { isPackageSymbol, originalSymbol } from './sourceSymbols.js';
import { annotation, classChain, fieldsFor, roles, stringArgument } from './sourceAnnotations.js';
import { commandResponseType } from './commandResponseType.js';
import ts from 'typescript';
import { SourceTypeResolver } from './SourceTypeResolver.js';
import type { SourceAnalysis } from './SourceAnalysis.js';
import type { SourceOperation } from './SourceOperation.js';
import { extractValidatorRules, type ValidatorRules } from './extractValidatorRules.js';
import type { TypeMappings } from './typeMappings.js';
import { sourceProgram } from './sourceProgram.js';
import { warningOption } from './sourceOperationOptions.js';
import { resolveIdentityDetails } from './resolveIdentityDetails.js';
import { collectSourceQueries } from './collectSourceQueries.js';
import { collectSourceRules } from './collectSourceRules.js';
import { metadataOwned, owned } from './generatedSourceOwnership.js';

type Collection = {
    checker: ts.TypeChecker; program: ts.Program; root: string; rootNamespace: string; hasMetadata: boolean;
    resolver: SourceTypeResolver; diagnostics: string[]; operations: SourceOperation[]; validators: ValidatorRules[];
    contributingFiles: Set<string>; targets: Map<string, ts.Symbol>; concepts: Map<string, { name: string; symbol: ts.Symbol }[]>;
};

type CommandScope = { path: string; namespace: string; routeOverride: string | undefined; classRoles: ReturnType<typeof roles> };

function conceptsFor(chain: readonly ts.ClassDeclaration[], checker: ts.TypeChecker): { name: string; symbol: ts.Symbol }[] {
    return chain.flatMap(owner => owner.members.filter(ts.isPropertyDeclaration)).flatMap(member => {
        const symbol = checker.getTypeAtLocation(member).getSymbol();
        return symbol && member.name && ts.isIdentifier(member.name) ? [{ name: member.name.text, symbol }] : [];
    });
}

const isHandle = (member: ts.ClassElement): member is ts.MethodDeclaration => ts.isMethodDeclaration(member) && member.name.getText() === 'handle';

function collectCommand(declaration: ts.ClassDeclaration, { path, namespace, routeOverride, classRoles }: CommandScope, state: Collection): void {
    const { checker, resolver, hasMetadata, operations, concepts, targets, diagnostics } = state;
    const owner = declaration.name!.text;
    const key = [namespace, owner].filter(Boolean).join('.');
    const classSymbol = checker.getSymbolAtLocation(declaration.name!);
    if (classSymbol) targets.set(key, classSymbol);
    const fields = fieldsFor(declaration, checker, resolver, diagnostics, hasMetadata);
    const chain = classChain(declaration, checker);
    concepts.set(key, conceptsFor(chain, checker));
    const handle = [...chain].reverse().flatMap(owner => owner.members).find(isHandle);
    if (!handle) throw new Error(`${path}: ${owner} requires handle()`);
    const result = checker.getReturnTypeOfSignature(checker.getSignatureFromDeclaration(handle)!);
    const response = commandResponseType(result, checker, handle);
    operations.push({ kind: ClientOperationKind.Command, name: owner, owner, namespace, routeOverride,
        treatWarningsAsErrors: warningOption(annotation(checker, declaration, 'command'), checker),
        roles: classRoles, fields, result: resolver.resolve(response ?? checker.getVoidType(), handle) });
}

const validatorBases = ['CommandValidator', 'QueryValidator', 'ConceptValidator', 'ModelValidator'];

function explicitValidatorTarget(validator: ts.Expression | undefined, checker: ts.TypeChecker): ts.Symbol | undefined {
    const argument = validator && ts.isCallExpression(validator) ? validator.arguments[0] : undefined;
    return argument ? originalSymbol(checker, argument) : undefined;
}

/** The target of a class extending one of Arc's validator bases, used only for generated metadata. */
function inheritedValidatorTarget(declaration: ts.ClassDeclaration, checker: ts.TypeChecker): ts.Symbol | undefined {
    return declaration.heritageClauses?.flatMap(clause => clause.types)
        .filter(base => validatorBases.some(name => isPackageSymbol(checker, base.expression, name, '@cratis/arc.core')))
        .map(base => base.typeArguments?.[0] && checker.getTypeFromTypeNode(base.typeArguments[0]).getSymbol())[0];
}

function collectValidator(declaration: ts.ClassDeclaration, path: string, state: Collection): void {
    const { checker, hasMetadata } = state;
    const validator = annotation(checker, declaration, 'validator');
    const explicitTarget = explicitValidatorTarget(validator, checker);
    const inheritedTarget = hasMetadata && !validator ? inheritedValidatorTarget(declaration, checker) : undefined;
    const target = explicitTarget || inheritedTarget;
    if (!target) return;
    state.validators.push(extractValidatorRules(declaration, target));
    state.contributingFiles.add(path);
}

function collectSupportingTypes(declaration: ts.ClassDeclaration, path: string, state: Collection): void {
    const { checker, root, resolver, diagnostics } = state;
    if (annotation(checker, declaration, 'derivedType', 'fundamentals')) {
        resolver.resolve(checker.getTypeAtLocation(declaration), declaration);
        state.contributingFiles.add(path);
    }
    if (annotation(checker, declaration, 'identityDetailsProvider')) {
        resolveIdentityDetails(declaration, checker, resolver, root, path, diagnostics);
        state.contributingFiles.add(path);
    }
}

/** The declared namespace, otherwise the root namespace plus the folders below the artifacts root. */
function namespaceFor(declaration: ts.ClassDeclaration, isCommand: boolean, path: string, { checker, root, rootNamespace }: Collection): string {
    const declared = stringArgument(annotation(checker, declaration, isCommand ? 'command' : 'readModel'), 'namespace');
    return declared ?? [rootNamespace, ...relative(root, dirname(path)).split(sep).filter(value => value && value !== '.')].filter(Boolean).join('.');
}

function collectDeclaration(declaration: ts.ClassDeclaration, path: string, state: Collection): void {
    const { checker, hasMetadata, resolver, operations, targets, concepts, program } = state;
    collectValidator(declaration, path, state);
    collectSupportingTypes(declaration, path, state);
    const isCommand = !!annotation(checker, declaration, 'command');
    const isModel = !!annotation(checker, declaration, 'readModel');
    if (!isCommand && !isModel) return;
    state.contributingFiles.add(path);
    const namespace = namespaceFor(declaration, isCommand, path, state);
    const owner = declaration.name!.text;
    const pathOverride = stringArgument(annotation(checker, declaration, 'path') ?? annotation(checker, declaration, 'route'));
    const classRoles = roles(checker, declaration);
    if (isCommand) collectCommand(declaration, { path, namespace, routeOverride: pathOverride, classRoles }, state);
    if (isModel) collectSourceQueries(declaration, checker, program, resolver, path, namespace, owner, pathOverride,
        classRoles, hasMetadata, operations, targets, concepts);
}

/** Hand-written, non-declaration source files; generated proxies and metadata are skipped. */
function analyzableFile(program: ts.Program, path: string): ts.SourceFile | undefined {
    const file = program.getSourceFile(path);
    if (!file || file.isDeclarationFile) return undefined;
    return owned(file.text) || metadataOwned(file.text) ? undefined : file;
}

function exportedSymbols(file: ts.SourceFile, checker: ts.TypeChecker): Set<ts.Symbol> {
    const module = checker.getSymbolAtLocation(file);
    return new Set(module ? checker.getExportsOfModule(module).map(symbol =>
        symbol.flags & ts.SymbolFlags.Alias ? checker.getAliasedSymbol(symbol) : symbol) : []);
}

function exportedClasses(file: ts.SourceFile, checker: ts.TypeChecker): ts.ClassDeclaration[] {
    const exports = exportedSymbols(file, checker);
    return file.statements.filter((declaration): declaration is ts.ClassDeclaration & { name: ts.Identifier } =>
        ts.isClassDeclaration(declaration) && !!declaration.name && exports.has(checker.getSymbolAtLocation(declaration.name)!));
}

function discoverClasses(state: Collection, visit?: (declaration: ts.ClassDeclaration) => void): void {
    const { checker, root, program } = state;
    for (const path of discoveryFiles(root).map(file => resolve(file))) {
        const file = analyzableFile(program, path);
        if (!file) continue;
        for (const declaration of exportedClasses(file, checker)) {
            visit?.(declaration);
            collectDeclaration(declaration, path, state);
        }
    }
}

/** Analyze commands, queries, models, and client-safe validation rules beneath an artifacts root. */
export function analyzeSource(project: string, artifacts: string, rootNamespace = '', generatedMetadata = false,
    program = sourceProgram(project), visit?: (declaration: ts.ClassDeclaration) => void,
    contributingFiles = new Set<string>(), typeMappings?: TypeMappings, scalarConceptSubclasses = false): SourceAnalysis & { readonly contributingFiles: readonly string[] } {
    const checker = program.getTypeChecker();
    const root = resolve(artifacts);
    const state: Collection = {
        checker, program, root, rootNamespace, hasMetadata: generatedMetadata,
        resolver: new SourceTypeResolver(checker, root, generatedMetadata, rootNamespace,
            declaration => contributingFiles.add(resolve(declaration.getSourceFile().fileName)), typeMappings, scalarConceptSubclasses),
        diagnostics: [], operations: [], validators: [], contributingFiles, targets: new Map(), concepts: new Map()
    };
    discoverClasses(state, visit);
    for (const type of state.resolver.unusedMappings())
        state.diagnostics.push(`Type mapping '${type}' did not match any type reachable from ${root}; check its namespace-qualified name`);
    if (!state.operations.length) throw new Error(`No @command or @readModel queries below ${root} in ${project}`);
    const recordedRules = collectSourceRules(state.targets, state.concepts, state.validators, state.operations, state.diagnostics);
    return { operations: state.operations, models: [...state.resolver.models.values()], contributingFiles: [...contributingFiles], recordedRules,
        diagnostics: [...new Set(state.diagnostics)] };
}
