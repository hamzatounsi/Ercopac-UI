import { GmProjectSchedulePageComponent } from './gm-project-schedule-page.component';

/**
 * Resource / supplier pickers of the bottom panel (Resources tab).
 * The filtering logic is plain component state, so the component is built without its
 * (many) injected services: only the fields these methods read are set.
 */
describe('GmProjectSchedulePageComponent resource and supplier pickers', () => {
  type Comp = GmProjectSchedulePageComponent & Record<string, any>;
  let comp: Comp;

  const users = [
    { id: 1, fullName: 'Federico Marino', resourceType: 'ELEC_ENG', departmentCode: 'ENG' },
    { id: 2, fullName: 'Alessia Fontana', resourceType: 'SW_ENG', departmentCode: 'ENG' },
    { id: 3, fullName: 'Matteo Colombo', resourceType: 'ELEC_ENG', departmentCode: 'ENG' },
    { id: 4, fullName: 'No Type User', resourceType: '', departmentCode: '' },
  ];
  const suppliers = [
    { id: 10, code: 'SUP-ELW', name: 'Elettrowire', resourceTypeCodes: ['ELEC_ENG'] },
    { id: 11, code: 'SUP-MFX', name: 'Metalfix', resourceTypeCodes: ['MECH_DES'] },
    { id: 12, code: null, name: 'Multi', resourceTypeCodes: [' elec_eng ', 'SITE_TECH'] },
    { id: 13, code: 'SUP-NONE', name: 'Unlinked', resourceTypeCodes: [] },
  ];

  beforeEach(() => {
    comp = Object.create(GmProjectSchedulePageComponent.prototype) as Comp;
    comp.resourceOptions = users.map(u => ({ ...u }));
    comp.filteredResourceOptions = [...comp.resourceOptions];
    comp.resourceOptionsLoaded = true;
    comp.resourceSearchTerm = '';
    comp.newResource = { resourceType: '', assignmentName: '', quantity: 1, unitsPercent: 100, cost: 0, assignedUserId: null };
    comp.supplierOptions = suppliers.map(s => ({ ...s }));
    comp.supplierOptionsLoaded = true;
    comp.newSupplier = { resourceType: '', assignmentName: '', quantity: 1, unitsPercent: 100, cost: 0, assignedUserId: null, supplierId: null };
  });

  describe('resource row', () => {
    it('lists only the resources of the picked resource type, grouped by type', () => {
      comp.onNewResourceTypeChange('ELEC_ENG');

      expect(comp.filteredResourceOptions.map(u => u.id)).toEqual([1, 3]);
      expect(comp.groupedResourceOptions.map(g => g.type)).toEqual(['ELEC_ENG']);
      expect(comp.showNoResourceForTypeHint).toBeFalse();
    });

    it('matches the resource type case-insensitively', () => {
      comp.onNewResourceTypeChange('sw_eng');
      expect(comp.filteredResourceOptions.map(u => u.id)).toEqual([2]);
    });

    it('shows every resource again when the type is cleared', () => {
      comp.onNewResourceTypeChange('ELEC_ENG');
      comp.onNewResourceTypeChange('');
      expect(comp.filteredResourceOptions.length).toBe(users.length);
      expect(comp.showNoResourceForTypeHint).toBeFalse();
    });

    it('shows the "no resource with this type" hint when nobody has the picked type', () => {
      comp.onNewResourceTypeChange('MECH_DES');
      expect(comp.filteredResourceOptions).toEqual([]);
      expect(comp.groupedResourceOptions).toEqual([]);
      expect(comp.showNoResourceForTypeHint).toBeTrue();
    });

    it('resets the picked resource when the type changes', () => {
      comp.newResource.assignedUserId = 2;
      comp.onNewResourceTypeChange('ELEC_ENG');
      expect(comp.newResource.assignedUserId).toBeNull();
    });

    it('reports a refused resource request as a load failure, not as "no resource with this type"', () => {
      comp.resourceOptions = [];
      comp.filteredResourceOptions = [];
      comp.resourceOptionsLoadFailed = true;
      comp.onNewResourceTypeChange('ELEC_ENG');
      expect(comp.showNoResourceForTypeHint).toBeFalse();
    });

    it('keeps the picked type when the resource list arrives later', () => {
      comp.resourceOptions = [];
      comp.filteredResourceOptions = [];
      comp.onNewResourceTypeChange('ELEC_ENG');
      expect(comp.filteredResourceOptions).toEqual([]);

      comp.resourceOptions = users.map(u => ({ ...u }));
      comp['filterResources']();
      expect(comp.filteredResourceOptions.map(u => u.id)).toEqual([1, 3]);
    });
  });

  describe('supplier row', () => {
    it('lists no supplier until a resource type is picked', () => {
      expect(comp.getNewSupplierOptions()).toEqual([]);
      expect(comp.showNoSupplierForTypeHint).toBeFalse();
    });

    it('lists only the suppliers whose resourceTypeCodes contain the picked type (trimmed, any case)', () => {
      comp.onNewSupplierResourceTypeChange('ELEC_ENG');
      expect(comp.getNewSupplierOptions().map(s => s.id)).toEqual([10, 12]);
      expect(comp.showNoSupplierForTypeHint).toBeFalse();
    });

    it('shows the "no supplier linked" hint when no supplier has the picked type', () => {
      comp.onNewSupplierResourceTypeChange('SW_ENG');
      expect(comp.getNewSupplierOptions()).toEqual([]);
      expect(comp.showNoSupplierForTypeHint).toBeTrue();
    });

    it('does not show the hint while the supplier list is still loading', () => {
      comp.supplierOptions = [];
      comp.supplierOptionsLoaded = false;
      comp.onNewSupplierResourceTypeChange('SW_ENG');
      expect(comp.showNoSupplierForTypeHint).toBeFalse();
    });

    it('reports a refused supplier request as a load failure, not as "no supplier linked"', () => {
      comp.supplierOptions = [];
      comp.supplierOptionsLoadFailed = true;
      comp.onNewSupplierResourceTypeChange('ELEC_ENG');
      expect(comp.showNoSupplierForTypeHint).toBeFalse();
    });

    it('clears a picked supplier that is not linked to the new type', () => {
      comp.onNewSupplierResourceTypeChange('ELEC_ENG');
      comp.newSupplier.supplierId = 10;
      comp.onNewSupplierResourceTypeChange('MECH_DES');
      expect(comp.newSupplier.supplierId).toBeNull();
      expect(comp.getNewSupplierOptions().map(s => s.id)).toEqual([11]);
    });
  });
});
