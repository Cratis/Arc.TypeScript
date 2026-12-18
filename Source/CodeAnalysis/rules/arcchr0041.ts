// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import { AST_NODE_TYPES, ESLintUtils, type TSESTree } from '@typescript-eslint/utils';
import * as ts from 'typescript';
import { typesFor } from './bindingTypes.js';
import { tsImported } from './syntax.js';

/** Collection operations that change documents or the collection itself. */
const writes = new Set(['insertOne', 'insertMany', 'updateOne', 'updateMany', 'replaceOne', 'deleteOne', 'deleteMany',
    'findOneAndUpdate', 'findOneAndReplace', 'findOneAndDelete', 'bulkWrite', 'drop', 'rename']);

const chronicleModules = ['@cratis/chronicle', '@cratis/chronicle/readModels', '@cratis/chronicle/projections', '@cratis/chronicle/reducers'];

/**
 * Decorators that make a class a Chronicle read model or declare how a projection or reducer builds it.
 * `nested` is left out, as in the .NET analyzer: it only marks a child object of a model that is backed by its other decorators.
 */
const backingDecorators = ['readModel', 'projection', 'reducer', 'passive', 'fromEvent', 'fromEvery', 'fromAll', 'fromAllEvents',
    'setFrom', 'setFromContext', 'setValue', 'addFrom', 'subtractFrom', 'increment', 'decrement', 'count', 'join', 'childrenFrom',
    'removedWith', 'removedWithJoin', 'clearWith', 'variantOf'];

/** The argument of a projection or reducer class decorator that names the read model it builds. */
const readModelArgument: Record<string, number> = { projection: 1, reducer: 2 };

/** Read models that a projection or reducer class elsewhere in the program builds, per program. */
const targetsByProgram = new WeakMap<ts.Program, Set<ts.Symbol>>();

function chronicleImport(checker: ts.TypeChecker, expression: ts.Expression, name: string): boolean {
    return chronicleModules.some(source => tsImported(checker, expression, source, name));
}

/** The read model named by a `@projection(id, Model)` or `@reducer(id, sequence, Model)` decorator. */
function decoratorTarget(checker: ts.TypeChecker, decorator: ts.Decorator): ts.Symbol | undefined {
    const call = decorator.expression;
    if (!ts.isCallExpression(call)) return undefined;
    const index = Object.entries(readModelArgument).find(([name]) => chronicleImport(checker, call.expression, name))?.[1];
    const model = index === undefined ? undefined : call.arguments[index];
    return model && checker.getSymbolAtLocation(model);
}

/** The read model named by an `implements IProjectionFor<Model>` clause. */
function heritageTarget(checker: ts.TypeChecker, heritage: ts.ExpressionWithTypeArguments): ts.Symbol | undefined {
    const model = heritage.typeArguments?.[0];
    return model && chronicleImport(checker, heritage.expression, 'IProjectionFor') ? checker.getTypeFromTypeNode(model).getSymbol() : undefined;
}

/**
 * Collect the read models targeted by `@projection(id, Model)`, `@reducer(id, sequence, Model)` and `implements IProjectionFor<Model>`,
 * the TypeScript counterparts of IProjectionFor and IReducerFor in the .NET analyzer.
 */
function projectionTargets(program: ts.Program, checker: ts.TypeChecker): Set<ts.Symbol> {
    const cached = targetsByProgram.get(program);
    if (cached) return cached;
    const targets = new Set<ts.Symbol>();
    const add = (symbol: ts.Symbol | undefined) => {
        if (symbol) targets.add(symbol.flags & ts.SymbolFlags.Alias ? checker.getAliasedSymbol(symbol) : symbol);
    };
    const visit = (node: ts.Node) => {
        if (ts.isClassLike(node)) {
            (ts.getDecorators(node) ?? []).forEach(decorator => add(decoratorTarget(checker, decorator)));
            (node.heritageClauses ?? []).flatMap(clause => clause.types).forEach(heritage => add(heritageTarget(checker, heritage)));
        }
        ts.forEachChild(node, visit);
    };
    for (const file of program.getSourceFiles()) {
        if (!file.isDeclarationFile && !program.isSourceFileFromExternalLibrary(file)) visit(file);
    }
    targetsByProgram.set(program, targets);
    return targets;
}

/** Warn when application code writes a Chronicle-backed read model through its MongoDB collection. */
export const arcchr0041 = ESLintUtils.RuleCreator.withoutDocs({
    meta: { type: 'problem', docs: { description: 'Write to a Chronicle-backed read model' },
        messages: { write: "'{{method}}' writes to read model '{{model}}', which only its Chronicle projection or reducer may change. " +
            'Append an event instead.' }, schema: [] },
    defaultOptions: [],
    create(context) {
        const types = typesFor(context);
        if (!types) return {};
        const { checker, program } = types;
        let targets: Set<ts.Symbol> | undefined;
        const isTarget = (type: ts.Type): boolean => {
            const symbol = type.getSymbol();
            return symbol !== undefined && (targets ??= projectionTargets(program, checker)).has(symbol);
        };
        const hasBackingDecorator = (declaration: ts.Node): boolean =>
            ts.canHaveDecorators(declaration) && (ts.getDecorators(declaration) ?? []).some(decorator => {
                const expression = ts.isCallExpression(decorator.expression) ? decorator.expression.expression : decorator.expression;
                return chronicleModules.some(source => backingDecorators.some(name => tsImported(checker, expression, source, name)));
            });
        const isBacked = (type: ts.Type): boolean => (type.getSymbol()?.declarations?.some(declaration =>
            ts.isClassDeclaration(declaration) && (hasBackingDecorator(declaration) || declaration.members.some(hasBackingDecorator))) ?? false) ||
            isTarget(type);
        const declaredIn = (type: ts.Type, name: string, fragment: RegExp): boolean => type.getSymbol()?.name === name &&
            (type.getSymbol()?.declarations?.some(declaration => fragment.test(declaration.getSourceFile().fileName)) ?? false);
        const typeArgument = (type: ts.Type): ts.Type | undefined =>
            type.flags & ts.TypeFlags.Object && (type as ts.ObjectType).objectFlags & ts.ObjectFlags.Reference ?
                checker.getTypeArguments(type as ts.TypeReference)[0] : undefined;
        /** The model type of a mongodb driver collection, or of the driver collection a model collection exposes as native. */
        const modelOf = (receiver: TSESTree.Node): ts.Type | undefined => {
            if (receiver.type === AST_NODE_TYPES.MemberExpression && !receiver.computed &&
                receiver.property.type === AST_NODE_TYPES.Identifier && receiver.property.name === 'native') {
                const owner = checker.getTypeAtLocation(types.node(receiver.object));
                if (declaredIn(owner, 'MongoCollection', /(@cratis\/arc\.mongodb|[\\/]Source[\\/]MongoDB[\\/])/)) return typeArgument(owner);
            }
            const type = checker.getTypeAtLocation(types.node(receiver));
            return declaredIn(type, 'Collection', /[\\/]mongodb[\\/]/) ? typeArgument(type) : undefined;
        };
        return { CallExpression(node) {
            const callee = node.callee;
            if (callee.type !== AST_NODE_TYPES.MemberExpression || callee.computed || callee.property.type !== AST_NODE_TYPES.Identifier ||
                !writes.has(callee.property.name)) return;
            const model = modelOf(callee.object);
            if (model && isBacked(model)) context.report({ node, messageId: 'write',
                data: { method: callee.property.name, model: model.getSymbol()?.name ?? 'model' } });
        } };
    }
});
