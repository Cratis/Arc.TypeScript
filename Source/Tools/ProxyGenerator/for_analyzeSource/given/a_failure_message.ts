// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.

export async function failureMessage(action: () => unknown): Promise<string> {
    try {
        await action();
        return '';
    } catch (error) {
        if (error instanceof Error) return error.message;
        throw error;
    }
}
