// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import { describe, it, should } from 'vitest';
import { AvailabilityTreeError, renderAvailabilityTree } from '../tree.js';
import type { Part } from '../engine.js';

should();
const part = (name: string, module: string, feature: string, slice: string): Part => ({ name, kind: 'command', module, feature, slice, gates: [] });

describe('when rendering the availability tree', () => {
    const tree = renderAvailabilityTree([
        part('Fleet.Commercial.Packages.Registering.RegisterPackage', 'Fleet', 'Commercial.Packages', 'Registering'),
        part('Fleet.Commercial.Packages.Listing.Package', 'Fleet', 'Commercial.Packages', 'Listing')
    ]);

    it('should export a constant shape', () => { tree.should.contain('export const availability = {'); tree.should.contain('} as const;'); });
    it('should nest the module', () => tree.should.contain('    Fleet: {'));
    it('should make each sub-feature a level of its own', () => tree.should.contain('        Commercial: {\n            Packages: {'));
    it('should name a part by the full name the server reports', () =>
        tree.should.contain("RegisterPackage: 'Fleet.Commercial.Packages.Registering.RegisterPackage'"));
    it('should order the levels by name', () => tree.indexOf('Listing').should.be.lessThan(tree.indexOf('Registering')));
    it('should render nothing as an empty object', () => renderAvailabilityTree([]).should.contain('export const availability = {} as const;'));
    it('should refuse a level named like a member of a node', () =>
        (() => renderAvailabilityTree([part('A.reason.Dock', 'A', 'reason', 'X')])).should.throw(AvailabilityTreeError, "'A.reason'"));
    it('should refuse a part and a level with the same name', () =>
        (() => renderAvailabilityTree([part('A.Dock', 'A', '', ''), part('A.X.Open', 'A', 'Dock', '')])).should.throw(AvailabilityTreeError, 'both a part'));
});
