import { Component, OnInit } from '@angular/core';
import { PmoService } from '../../services/pmo.service';  // ✅ FIX 1 : chemin correct

interface Step {
  id: string;
  name: string;
  responsible: string;
  deliverable: string;
  template?: string;
  mandatory: boolean;
}

interface Phase {
  id: number;
  name: string;
  steps: Step[];
  gate: string;
  purpose: string;
  color: string;
}

// Phase vide par défaut (utilisée pendant le chargement)
const EMPTY_PHASE: Phase = {
  id: 0, name: '', steps: [], gate: '', purpose: '', color: ''
};

@Component({
  selector: 'app-my-process',
  templateUrl: './my-process.component.html',
  styleUrls: ['./my-process.component.scss']
})
export class MyProcessComponent implements OnInit {
  phases: Phase[] = [];
  selectedPhaseId: number | null = null;
  loading = false;

  responsibleRoles: string[] = ['PM', 'PMO', 'Engineering', 'Procurement', 'Finance', 'Site manager', 'Customer', 'Quality'];

  templateOptions: { name: string; version: string }[] = [
    { name: 'Project charter', version: 'v2.1' },
    { name: 'Kick-off meeting deck', version: 'v1.4' },
    { name: 'Gantt standard template', version: 'v3.0' },
    { name: 'Risk register', version: 'v1.2' },
    { name: 'Monthly project report', version: 'v2.0' },
    { name: 'Change request form', version: 'v1.1' },
    { name: 'FAT checklist', version: 'v1.6' },
    { name: 'Lessons learned workshop', version: 'v1.0' }
  ];

  showNewPhaseModal = false;
  newPhase = { name: '', gate: '', color: 'Blue', purpose: '' };

  showEditPhaseModal = false;
  editPhaseForm = { id: 0, name: '', gate: '', color: 'Blue', purpose: '' };

  showStepModal = false;
  newStep = { name: '', responsible: 'PM', deliverable: '', template: '', mandatory: true };

  constructor(private pmoService: PmoService) {}

  ngOnInit(): void {
    this.loadPhases();
  }

  loadPhases(): void {
    this.loading = true;
    this.pmoService.getPhases().subscribe({
      next: (phases: Phase[]) => {
        this.phases = phases;
        if (this.phases.length > 0 && !this.selectedPhaseId) {
          this.selectedPhaseId = this.phases[0].id;
        }
        this.loading = false;
      },
      error: () => {
        this.phases = this.getDefaultPhases();
        if (this.phases.length > 0 && !this.selectedPhaseId) {
          this.selectedPhaseId = this.phases[0].id;
        }
        this.loading = false;
      }
    });
  }

  private getDefaultPhases(): Phase[] {
    return [
      {
        id: 1, name: 'Initiation', color: 'blue',
        purpose: 'Confirm the business case, the team and the contract scope.',
        gate: 'G1 · Project approved',
        steps: [
          { id: '1.1', name: 'Hand-over from Sales', responsible: 'PM', deliverable: 'Signed contract & sales hand-over notes', mandatory: true },
          { id: '1.2', name: 'Write the project charter', responsible: 'PM', deliverable: 'Project charter', template: 'Project charter', mandatory: true },
          { id: '1.3', name: 'Internal & customer kick-off', responsible: 'PM', deliverable: 'Kick-off minutes', template: 'Kick-off meeting deck', mandatory: true }
        ]
      },
      {
        id: 2, name: 'Planning', color: 'green',
        purpose: 'Define scope, schedule, budget and risks.',
        gate: 'G2 · Baseline frozen',
        steps: [
          { id: '2.1', name: 'Build the WBS', responsible: 'PM', deliverable: 'WBS document', template: 'Gantt standard template', mandatory: true },
          { id: '2.2', name: 'Risk assessment', responsible: 'PM', deliverable: 'Risk register', template: 'Risk register', mandatory: true },
          { id: '2.3', name: 'Budget approval', responsible: 'PM', deliverable: 'Approved budget', mandatory: true }
        ]
      },
      {
        id: 3, name: 'Execution', color: 'orange',
        purpose: 'Deliver the project work.',
        gate: 'G3 · Ready to ship',
        steps: [
          { id: '3.1', name: 'Monthly status report', responsible: 'PM', deliverable: 'Status report', template: 'Monthly project report', mandatory: true },
          { id: '3.2', name: 'Change request handling', responsible: 'PM', deliverable: 'Change log', template: 'Change request form', mandatory: true }
        ]
      },
      {
        id: 4, name: 'Monitoring', color: 'purple',
        purpose: 'Track performance and quality.',
        gate: 'G4 · Customer acceptance',
        steps: [
          { id: '4.1', name: 'FAT execution', responsible: 'Quality', deliverable: 'FAT report', template: 'FAT checklist', mandatory: true },
          { id: '4.2', name: 'Variance review', responsible: 'PM', deliverable: 'Variance analysis', mandatory: false }
        ]
      },
      {
        id: 5, name: 'Closing', color: 'red',
        purpose: 'Formally close the project.',
        gate: 'G5 · Project closed',
        steps: [
          { id: '5.1', name: 'Lessons learned workshop', responsible: 'PM', deliverable: 'Lessons learned doc', template: 'Lessons learned workshop', mandatory: true },
          { id: '5.2', name: 'Final acceptance', responsible: 'Sponsor', deliverable: 'Signed acceptance', mandatory: true }
        ]
      }
    ];
  }

  // ✅ FIX 2 : retourne TOUJOURS une Phase (jamais undefined)
  get selectedPhase(): Phase {
    const found = this.phases.find(p => p.id === this.selectedPhaseId);
    return found ?? this.phases[0] ?? EMPTY_PHASE;
  }

  get hasPhases(): boolean {
    return this.phases.length > 0;
  }

  get selectedPhaseIndex(): number {
    return this.phases.findIndex(p => p.id === this.selectedPhaseId);
  }

  get totalSteps(): number {
    return this.phases.reduce((s, p) => s + p.steps.length, 0);
  }

  get mandatorySteps(): number {
    return this.phases.reduce((s, p) => s + p.steps.filter(x => x.mandatory).length, 0);
  }

  get linkedTemplates(): number {
    return this.phases.reduce((s, p) => s + p.steps.filter(x => x.template).length, 0);
  }

  get rolesInvolved(): string[] {
    const roles = new Set<string>();
    this.phases.forEach(p => p.steps.forEach(s => roles.add(s.responsible)));
    return Array.from(roles);
  }

  selectPhase(id: number): void { this.selectedPhaseId = id; }

  prevPhase(): void {
    const i = this.selectedPhaseIndex;
    if (i > 0) this.selectPhase(this.phases[i - 1].id);
  }

  nextPhase(): void {
    const i = this.selectedPhaseIndex;
    if (i < this.phases.length - 1) this.selectPhase(this.phases[i + 1].id);
  }

  openNewPhaseModal(): void { this.showNewPhaseModal = true; }
  closeNewPhaseModal(): void {
    this.showNewPhaseModal = false;
    this.newPhase = { name: '', gate: '', color: 'Blue', purpose: '' };
  }
  saveNewPhase(): void {
    if (!this.newPhase.name.trim()) return;
    const newId = this.phases.length + 1;
    this.phases.push({
      id: newId,
      name: this.newPhase.name,
      color: this.newPhase.color.toLowerCase(),
      purpose: this.newPhase.purpose,
      gate: this.newPhase.gate || `G${newId} · TBD`,
      steps: []
    });
    this.selectedPhaseId = newId;
    this.closeNewPhaseModal();
  }

  // ✅ FIX 3 : plus besoin de vérifier 'p' car selectedPhase est toujours défini
  openEditPhaseModal(): void {
    const p = this.selectedPhase;
    this.editPhaseForm = {
      id: p.id,
      name: p.name,
      gate: p.gate,
      color: this.capitalize(p.color),
      purpose: p.purpose
    };
    this.showEditPhaseModal = true;
  }

  closeEditPhaseModal(): void { this.showEditPhaseModal = false; }

  saveEditPhase(): void {
    if (!this.editPhaseForm.name.trim()) return;
    const p = this.selectedPhase;
    p.name = this.editPhaseForm.name;
    p.gate = this.editPhaseForm.gate;
    p.color = this.editPhaseForm.color.toLowerCase();
    p.purpose = this.editPhaseForm.purpose;
    this.closeEditPhaseModal();
  }

  deletePhase(): void {
    if (this.phases.length <= 1) return;
    const idx = this.selectedPhaseIndex;
    this.phases.splice(idx, 1);
    this.phases.forEach((p, i) => { p.id = i + 1; });
    this.selectedPhaseId = this.phases[Math.max(0, idx - 1)].id;
    this.closeEditPhaseModal();
  }

  openAddStepModal(): void {
    this.newStep = { name: '', responsible: 'PM', deliverable: '', template: '', mandatory: true };
    this.showStepModal = true;
  }
  closeStepModal(): void { this.showStepModal = false; }

  saveNewStep(): void {
    if (!this.newStep.name.trim()) return;
    const p = this.selectedPhase;
    p.steps.push({
      id: `${p.id}.${p.steps.length + 1}`,
      name: this.newStep.name,
      responsible: this.newStep.responsible,
      deliverable: this.newStep.deliverable || '—',
      template: this.newStep.template || undefined,
      mandatory: this.newStep.mandatory
    });
    this.closeStepModal();
  }

  private capitalize(s: string): string { return s.charAt(0).toUpperCase() + s.slice(1); }

  templateLabel(name: string): string {
    const t = this.templateOptions.find(o => o.name === name);
    return t ? `${t.name} (${t.version})` : name;
  }
}