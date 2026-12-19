// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import ts from 'typescript';
import { canonicalMetadataSignature } from '@cratis/arc.core';
import { annotation, classChain } from './sourceAnnotations.js';
import { isPackageSymbol, originalSymbol } from './sourceSymbols.js';
import { MetadataImports } from './MetadataImports.js';
import { metadataParameter } from './metadataParameter.js';
import { metadataResult } from './metadataResult.js';
import { queryResult } from './queryResult.js';
import { describeCommandResponse } from './commandResponseType.js';
import { isOutcomeType } from './isOutcomeType.js';

const callArguments = (expression: ts.Expression | undefined): readonly ts.Expression[] =>
    expression && ts.isCallExpression(expression) ? expression.arguments : [];
const method = (member: ts.ClassElement, name: string): member is ts.MethodDeclaration =>
    ts.isMethodDeclaration(member) && member.name.getText() === name;
const summary = (node: ts.Node): string | undefined => ts.getJSDocCommentsAndTags(node)
    .filter(ts.isJSDoc).map(doc => ts.getTextOfJSDocComment(doc.comment)?.trim()).find(Boolean);

const isTypeToken = (binding: ts.Expression | undefined): binding is ts.Identifier | ts.PropertyAccessExpression =>
    !!binding && (ts.isIdentifier(binding) || ts.isPropertyAccessExpression(binding));
const literalKinds: ReadonlySet<ts.SyntaxKind> = new Set([ts.SyntaxKind.TrueKeyword, ts.SyntaxKind.FalseKeyword, ts.SyntaxKind.NullKeyword]);
const isLiteral = (expression: ts.Expression): boolean =>
    ts.isStringLiteral(expression) || ts.isNumericLiteral(expression) || literalKinds.has(expression.kind);
function isOptionalField(field: ts.PropertyDeclaration, checker: ts.TypeChecker): boolean {
    if (field.questionToken || field.initializer) return true;
    return !!annotation(checker, field, 'optional') || !!annotation(checker, field, 'defaultValue');
}
const includesNull = (type: ts.Type): boolean => type.isUnion() && type.types.some(part => !!(part.flags & ts.TypeFlags.Null));
const isEnumMemberType = (type: ts.Type): boolean => !!type.symbol?.declarations?.some(ts.isEnumMember);
/** The enum a property is typed as: its alias, or the parent of an enum member type (alone or in a union). */
function enumSymbolFor(propertyType: ts.Type, checker: ts.TypeChecker): ts.Symbol | undefined {
    if (propertyType.aliasSymbol) return propertyType.aliasSymbol;
    const member = propertyType.isUnion() ? propertyType.types.find(isEnumMemberType) : propertyType;
    const enumMember = member?.symbol?.declarations?.find(ts.isEnumMember);
    return enumMember?.parent.name ? checker.getSymbolAtLocation(enumMember.parent.name) : undefined;
}
function enumValuesFor(field: ts.PropertyDeclaration, name: string, propertyType: ts.Type, checker: ts.TypeChecker) {
    const enumDeclaration = enumSymbolFor(propertyType, checker)?.declarations?.find(ts.isEnumDeclaration);
    const values = enumDeclaration?.members.map(item => checker.getConstantValue(item));
    if (values?.some(value => value === undefined)) throw new Error(`${field.getSourceFile().fileName}: unsupported enum ${name}`);
    return values;
}
function renderFieldOptions(field: ts.PropertyDeclaration, checker: ts.TypeChecker): string {
    const name = field.name.getText();
    const propertyType = checker.getTypeAtLocation(field);
    const optional = isOptionalField(field, checker);
    const nullable = !!annotation(checker, field, 'nullable') || includesNull(propertyType);
    const defaultValue = callArguments(annotation(checker, field, 'defaultValue'))[0] ?? field.initializer;
    if (defaultValue && !isLiteral(defaultValue))
        throw new Error(`${field.getSourceFile().fileName}: generated default for ${name} must be a literal`);
    const values = enumValuesFor(field, name, propertyType, checker);
    const defaultText = defaultValue ? `, defaultValue: ${defaultValue.getText()}` : '';
    const valuesText = values ? `, values: ${JSON.stringify(values)}` : '';
    return `${JSON.stringify(name)}: { optional: ${optional}, nullable: ${nullable}${defaultText}${valuesText} }`;
}

type Context = { checker: ts.TypeChecker; imports: MetadataImports };
type Validator = ts.ExpressionWithTypeArguments | undefined;
const validatorBases = ['CommandValidator', 'QueryValidator', 'ConceptValidator', 'ModelValidator'];
function validatorFor(declaration: ts.ClassDeclaration, checker: ts.TypeChecker): Validator {
    return declaration.heritageClauses?.flatMap(clause => clause.types).find(base =>
        validatorBases.some(name => isPackageSymbol(checker, base.expression, name, '@cratis/arc.core')));
}
function fieldBinding(field: ts.PropertyDeclaration, checker: ts.TypeChecker): readonly [string, string] {
    const binding = callArguments(annotation(checker, field, 'field', 'fundamentals'))[0];
    if (!isTypeToken(binding))
        throw new Error(`${field.getSourceFile().fileName}: @field requires a static type token for generated metadata`);
    return [field.name.getText(), originalSymbol(checker, binding)?.getName() ?? binding.getText()] as const;
}
/** The nearest declaration of a method along the class chain, base first as declared. */
const inheritedMethod = (chain: readonly ts.ClassDeclaration[], name: string): ts.MethodDeclaration | undefined =>
    [...chain].reverse().flatMap(owner => owner.members).find(member => method(member, name)) as ts.MethodDeclaration | undefined;
const isDefaultedOrRest = (parameter: ts.ParameterDeclaration): boolean => !!parameter.initializer || !!parameter.dotDotDotToken;
/** Required positional parameters before the first defaulted or rest parameter. */
function arity(member: ts.MethodDeclaration | undefined): number | null {
    if (!member) return null;
    const firstOptional = member.parameters.findIndex(isDefaultedOrRest);
    return Math.max(0, firstOptional < 0 ? member.parameters.length : firstOptional);
}
const hasExplicitInjection = (member: ts.MethodDeclaration, checker: ts.TypeChecker): boolean =>
    callArguments(annotation(checker, member, 'inject')).length > 0;
const awaitedReturn = (signature: ts.Signature, checker: ts.TypeChecker): ts.Type =>
    checker.getAwaitedType(checker.getReturnTypeOfSignature(signature)) ?? checker.getReturnTypeOfSignature(signature);
const unionParts = (type: ts.Type | undefined): readonly ts.Type[] => type?.isUnion() ? type.types : type ? [type] : [];
/** The non-null, non-outcome value provide() returns, if any. */
function providedType(provide: ts.MethodDeclaration | undefined, checker: ts.TypeChecker): ts.Type | undefined {
    const result = provide && checker.getSignatureFromDeclaration(provide);
    const returnType = result && awaitedReturn(result, checker);
    return unionParts(returnType).find(part => !(part.flags & (ts.TypeFlags.Null | ts.TypeFlags.Undefined)) && !isOutcomeType(part, checker));
}
function throwIfHandleRejectsProvided(handle: ts.MethodDeclaration, provide: ts.MethodDeclaration | undefined, checker: ts.TypeChecker) {
    const provided = providedType(provide, checker);
    const first = handle.parameters[0];
    if (!provided || !first) return;
    if (checker.isTypeAssignableTo(provided, checker.getTypeAtLocation(first))) return;
    throw new Error(`${first.getSourceFile().fileName}:${first.getSourceFile().getLineAndCharacterOfPosition(first.getStart()).line + 1}: ` +
        `First handle parameter must accept the value returned by provide()`);
}
const parameterList = (parameters: readonly ts.ParameterDeclaration[], { checker, imports }: Context, owner: 'handle' | 'provide' | 'query'): string =>
    `[${parameters.map(parameter => metadataParameter(parameter, checker, imports, owner)).join(', ')}]`;
function injectedBindings(handle: ts.MethodDeclaration | undefined, provide: ts.MethodDeclaration | undefined, context: Context): string[] {
    const injected: string[] = [];
    if (handle && !hasExplicitInjection(handle, context.checker)) {
        throwIfHandleRejectsProvided(handle, provide, context.checker);
        const parameters = provide ? handle.parameters.slice(1) : handle.parameters;
        injected.push(`['handle', ${parameterList(parameters, context, 'handle')}]`);
    }
    if (provide && !hasExplicitInjection(provide, context.checker))
        injected.push(`['provide', ${parameterList(provide.parameters, context, 'provide')}]`);
    return injected;
}
function renderQueryEntry(query: ts.MethodDeclaration, context: Context): string {
    const { checker, imports } = context;
    const explicit = callArguments(annotation(checker, query, 'query')).some(argument => ts.isCallExpression(argument));
    const signature = checker.getSignatureFromDeclaration(query);
    if (!signature) throw new Error(`${query.getSourceFile().fileName}: missing query signature`);
    const result = queryResult(checker.getReturnTypeOfSignature(signature), checker, query);
    const parameters = explicit ? 'undefined' : parameterList(query.parameters, context, 'query');
    return `[${JSON.stringify(query.name.getText())}, { parameters: ${parameters}, generated: ${!explicit}, observable: ${result.observable}, ` +
        `result: ${metadataResult(result.type, checker, imports, query, result.paged, result.observable)} }]`;
}
function validatorTarget(validator: Validator, { checker, imports }: Context): string | undefined {
    const target = validator?.typeArguments?.[0];
    const targetType = target && checker.getTypeFromTypeNode(target);
    return targetType ? imports.classToken(targetType, target) : undefined;
}
type HandleShapes = { handleReturn: ts.Type; responseShape: string; valueShape: string };
const voidShape = "{ cardinality: 'void', nullable: false }";
function responseShapeFor(handle: ts.MethodDeclaration, handleReturn: ts.Type, { checker, imports }: Context): { shape: string; type?: ts.Type } {
    const response = describeCommandResponse(handleReturn, checker, handle);
    const responseType = response.response;
    if (!responseType) return { shape: voidShape };
    const paths = checker.isArrayType(responseType) ? response.paths.flatMap(path => path.response ? [path.response] : []) : undefined;
    return { shape: metadataResult(responseType, checker, imports, handle, false, undefined, true, paths), type: responseType };
}
function handleShapes(handle: ts.MethodDeclaration | undefined, context: Context): HandleShapes | undefined {
    const { checker, imports } = context;
    const handleSignature = handle && checker.getSignatureFromDeclaration(handle);
    const handleReturn = handleSignature && awaitedReturn(handleSignature, checker);
    if (!handleReturn) return undefined;
    const response = responseShapeFor(handle!, handleReturn, context);
    const valueParts = unionParts(handleReturn).filter(part => !isOutcomeType(part, checker)).map(part => checker.getAwaitedType(part) ?? part);
    const valueShape = response.type === handleReturn ? response.shape :
        metadataResult(handleReturn, checker, imports, handle!, false, undefined, false, valueParts);
    return { handleReturn, responseShape: response.shape, valueShape };
}
const entry = (condition: unknown, text: () => string): string => condition ? text() : '';
const summaryEntries = (queries: readonly ts.MethodDeclaration[]): string =>
    queries.filter(query => summary(query)).map(query => `[${JSON.stringify(query.name.getText())}, ${JSON.stringify(summary(query))}]`).join(', ');
const hasInjected = (injected: readonly string[], owner: string): boolean => injected.some(binding => binding.startsWith(`['${owner}'`));
type Rendered = {
    declaration: ts.ClassDeclaration; isCommand: boolean; isModel: boolean; queries: readonly ts.MethodDeclaration[];
    shapes: HandleShapes | undefined; handle: ts.MethodDeclaration | undefined; provide: ts.MethodDeclaration | undefined;
    injected: readonly string[]; queryEntries: readonly string[]; fieldOptions: readonly string[]; targetToken: string | undefined;
};
function handleEntries({ shapes, handle, provide, injected }: Rendered): string {
    return entry(shapes, () => ` handleResult: ${shapes!.responseShape},${entry(shapes!.valueShape !== shapes!.responseShape,
        () => ` handleValueResult: ${shapes!.valueShape},`)}`) +
        entry(handle && hasInjected(injected, 'handle'), () => ` handleParameters: ${handle!.parameters.length - Number(!!provide)},`) +
        entry(provide && hasInjected(injected, 'provide'), () => ` provideParameters: ${provide!.parameters.length},`);
}
function metadataEntries(rendered: Rendered): string {
    const { declaration, isCommand, isModel, queries, injected, queryEntries, fieldOptions, targetToken } = rendered;
    return `${isCommand ? ' command: true,' : ''}${isModel ? ' readModel: true,' : ''}` +
        entry(summary(declaration), () => ` summary: ${JSON.stringify(summary(declaration))},`) +
        entry(queries.some(query => summary(query)), () => ` methodSummaries: new Map([${summaryEntries(queries)}]),`) +
        handleEntries(rendered) +
        entry(injected.length, () => ` generatedBindings: true, injected: new Map([${injected.join(', ')}]),`) +
        entry(queryEntries.length, () => ` queryMethods: new Map([${queryEntries.join(', ')}]),`) +
        entry(fieldOptions.length, () => ` fieldOptions: new Map(Object.entries({ ${fieldOptions.join(', ')} })),`) +
        entry(targetToken, () => ` validatorTarget: ${targetToken},`);
}

/** Render one class's generated fallback; explicit decorator bindings still take precedence. */
export function renderArtifactMetadata(declaration: ts.ClassDeclaration, checker: ts.TypeChecker, imports: MetadataImports): string | undefined {
    const isCommand = !!annotation(checker, declaration, 'command');
    const isModel = !!annotation(checker, declaration, 'readModel');
    const validator = validatorFor(declaration, checker);
    if (![isCommand, isModel, validator].some(Boolean)) return undefined;
    const symbol = checker.getSymbolAtLocation(declaration.name!);
    if (!symbol) throw new Error(`${declaration.getSourceFile().fileName}: missing artifact symbol`);
    const context = { checker, imports };
    // Import registration order shapes generated names: type, handle/provide parameters, queries, validator target, handle results.
    const type = imports.symbol(symbol, declaration, declaration);
    const chain = classChain(declaration, checker);
    const fields = chain.flatMap(owner => owner.members.filter(ts.isPropertyDeclaration)).filter(member =>
        !!annotation(checker, member, 'field', 'fundamentals'));
    const fieldNames = fields.map(field => fieldBinding(field, checker));
    const fieldOptions = fields.map(field => renderFieldOptions(field, checker));
    const handle = inheritedMethod(chain, 'handle');
    const provide = inheritedMethod(chain, 'provide');
    const queries = declaration.members.filter(ts.isMethodDeclaration).filter(member => !!annotation(checker, member, 'query'));
    const signature = canonicalMetadataSignature(declaration.name!.text, fieldNames, arity(handle), arity(provide),
        queries.map(query => [query.name.getText(), arity(query)] as const));
    const injected = injectedBindings(handle, provide, context);
    const queryEntries = queries.map(query => renderQueryEntry(query, context));
    const targetToken = validatorTarget(validator, context);
    const shapes = handleShapes(handle, context);
    const rendered = { declaration, isCommand, isModel, queries, shapes, handle, provide, injected, queryEntries, fieldOptions, targetToken };
    return `{ type: ${type}, signature: ${JSON.stringify(signature)}, metadata: {${metadataEntries(rendered)} } }`;
}
