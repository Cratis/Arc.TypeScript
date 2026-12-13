// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import { field } from '@cratis/fundamentals';
import { eventType } from '@cratis/chronicle/events';
import { fromEvent, removedWith } from '@cratis/chronicle/projections';
import { command, key, readModel } from '@cratis/arc.core';

@eventType('ArcTypeScriptBranchItemAdded')
export class BranchItemAdded { @field(String) name: string; constructor(name: string) { this.name = name; } }

@eventType('ArcTypeScriptBranchItemRemoved')
export class BranchItemRemoved { }

@command()
export class AddBranchItem {
    @field(String) @key() id = '';
    @field(String) name = '';
    handle(): BranchItemAdded { return new BranchItemAdded(this.name); }
}

@command()
export class RemoveBranchItem {
    @field(String) @key() id = '';
    handle(): BranchItemRemoved { return new BranchItemRemoved(); }
}

@readModel()
@fromEvent(BranchItemAdded)
@removedWith(BranchItemRemoved)
export class BranchItem {
    static readonly readModelId = 'ArcTypeScriptBranchItem';
    @field(String) id = '';
    @field(String) name = '';
}
