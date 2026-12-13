// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.

/** Thrown when work running in a branch starts another branch; Chronicle has no branch on a branch. */
export class BranchCannotStartInABranch extends Error {
    /**
     * @param branchName - The name of the branch that was to be started.
     * @param namespace - The namespace of the branch the work runs in.
     */
    constructor(readonly branchName: string, readonly namespace: string) {
        super(`The branch '${branchName}' cannot be started from '${namespace}': work running in a branch cannot start another branch.`);
        this.name = 'BranchCannotStartInABranch';
    }
}
