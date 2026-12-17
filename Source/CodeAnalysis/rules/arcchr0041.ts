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

/** Decorators that make a class a Chronicle read model or declare how a projection or reducer builds it. */
const backingDecorators = ['readModel', 'projection', 'reducer', 'passive', 'fromEvent', 'fromEvery', 'fromAll', 'fromAllEvents',
    'setFrom', 'setFromContext', 'setValue', 'addFrom', 'subtractFrom', 'increment', 'decrement', 'count', 'join', 'childrenFrom',
    'nested', 'removedWith', 'removedWithJoin', 'clearWith', 'variantOf'];

/** Warn when application code writes a Chronicle-backed read model through its MongoDB collection. */
export const arcchr0041 = ESLintUtils.RuleCreator.withoutDocs({
    meta: { type: 'problem', docs: { description: 'Write to a Chronicle-backed read model' },
        messages: { write: "'{{method}}' writes to read model '{{model}}', which only its Chronicle projection or reducer may change. " +
            'Append an event instead.' }, schema: [] },
    defaultOptions: [],
    create(context) {
        const types = typesFor(context);
        if (!types) return {};
        const { checker } = types;
        const hasBackingDecorator = (declaration: ts.Node): boolean =>
            ts.canHaveDecorators(declaration) && (ts.getDecorators(declaration) ?? []).some(decorator => {
                const expression = ts.isCallExpression(decorator.expression) ? decorator.expression.expression : decorator.expression;
                return chronicleModules.some(source => backingDecorators.some(name => tsImported(checker, expression, source, name)));
            });
        const isBacked = (type: ts.Type): boolean => type.getSymbol()?.declarations?.some(declaration =>
            ts.isClassDeclaration(declaration) && (hasBackingDecorator(declaration) || declaration.members.some(hasBackingDecorator))) ?? false;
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
