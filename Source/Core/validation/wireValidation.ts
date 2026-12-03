// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import type { ExecutionContext } from '../execution/ExecutionContext.js';
import { hasLocalization } from '../localization/uiLanguage.js';
import { scalarMessageArguments } from './MessageArguments.js';
import type { ValidationResult } from './ValidationResult.js';

export function wireValidation(findings: ValidationResult[], context: ExecutionContext): ValidationResult[] {
    if (!findings.some(finding => finding.messageArguments !== undefined)) return findings;
    const localized = hasLocalization(context);
    return findings.map(finding => {
        const { messageArguments, ...unchanged } = finding;
        if (messageArguments === undefined) return finding;
        return localized ? { ...unchanged, messageArguments: scalarMessageArguments(messageArguments) } : unchanged;
    });
}
