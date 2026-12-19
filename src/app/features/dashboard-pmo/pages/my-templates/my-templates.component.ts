import { Component, OnInit } from '@angular/core';
import { PmoService } from '../../services/pmo.service';

interface Template {
  id: number;
  name: string;
  category: string;
  version: string;
  owner: string;
  phase: string;
  description: string;
  usedInSteps: number;
  updatedAt: string;
  link?: string;
  file?: File;
}

interface CategoryOption {
  key: string;
  icon: string;
}

@Component({
  selector: 'app-my-templates',
  templateUrl: './my-templates.component.html',
  styleUrls: ['./my-templates.component.scss']
})
export class MyTemplatesComponent implements OnInit {
  templates: Template[] = [];
  loading = false;

  categories: CategoryOption[] = [
    { key: 'All', icon: '' },
    { key: 'Plan', icon: '📐' },
    { key: 'Report', icon: '📊' },
    { key: 'Checklist', icon: '✅' },
    { key: 'Contract', icon: '📝' },
    { key: 'Risk', icon: '⚠️' },
    { key: 'Meeting', icon: '👥' },
    { key: 'Other', icon: '📄' }
  ];

  categoryIcons: Record<string, string> = {
    'Plan': '📐',
    'Report': '📊',
    'Checklist': '✅',
    'Contract': '📝',
    'Risk': '⚠️',
    'Meeting': '👥',
    'Other': '📄'
  };

  phases = ['Initiation', 'Planning', 'Execution', 'Monitoring', 'Closing'];
  owners = ['PMO', 'PM', 'Quality', 'Finance', 'Engineering'];

  selectedCategory = 'All';
  searchQuery = '';

  showNewTemplateModal = false;
  showEditTemplateModal = false;
  editingTemplate: Template | null = null;

  newTemplate = { name: '', category: 'Plan', phase: '', owner: 'PMO', description: '', file: null as File | null };

  constructor(private pmoService: PmoService) {}

  ngOnInit(): void {
    this.loadTemplates();
  }

  // ✅ CHARGEMENT DEPUIS LE BACKEND
  loadTemplates(): void {
    this.loading = true;
    this.pmoService.getTemplates().subscribe({
      next: (templates: any[]) => {
        this.templates = templates.map(t => ({
          id: t.id,
          name: t.name,
          category: t.category,
          version: t.version || 'v1.0',
          owner: t.owner || 'PMO',
          phase: t.phase || '',
          description: t.description || '',
          usedInSteps: t.usedInSteps || 0,
          updatedAt: this.formatDate(t.updatedAt),
          link: t.link
        }));
        this.loading = false;
      },
      error: (err) => {
        console.error('Erreur chargement templates:', err);
        this.templates = [];
        this.loading = false;
      }
    });
  }

  get filteredTemplates(): Template[] {
    return this.templates.filter(t => {
      const matchesCategory = this.selectedCategory === 'All' || t.category === this.selectedCategory;
      const q = this.searchQuery.toLowerCase();
      const matchesSearch = !q ||
        t.name.toLowerCase().includes(q) ||
        t.description.toLowerCase().includes(q);
      return matchesCategory && matchesSearch;
    });
  }

  getCategoryCount(cat: string): number {
    return cat === 'All' ? this.templates.length : this.templates.filter(t => t.category === cat).length;
  }

  selectCategory(cat: string): void {
    this.selectedCategory = cat;
  }

  // ✅ CRÉATION VIA API
  saveNewTemplate(): void {
    if (!this.newTemplate.name.trim()) return;

    const payload = {
      name: this.newTemplate.name,
      category: this.newTemplate.category,
      phase: this.newTemplate.phase,
      owner: this.newTemplate.owner,
      description: this.newTemplate.description,
      version: 'v1.0'
    };

    this.pmoService.createTemplate(payload).subscribe({
      next: (created: any) => {
        this.templates.unshift({
          id: created.id,
          name: created.name,
          category: created.category,
          version: created.version || 'v1.0',
          owner: created.owner || 'PMO',
          phase: created.phase || '',
          description: created.description || '',
          usedInSteps: created.usedInSteps || 0,
          updatedAt: this.formatDate(created.updatedAt),
          link: created.link
        });
        this.closeNewTemplateModal();
      },
      error: (err) => console.error('Erreur création template:', err)
    });
  }

  // ✅ MODIFICATION VIA API
  saveEditTemplate(): void {
    if (!this.editingTemplate || !this.editingTemplate.name.trim()) return;

    const payload = {
      name: this.editingTemplate.name,
      category: this.editingTemplate.category,
      version: this.editingTemplate.version,
      owner: this.editingTemplate.owner,
      phase: this.editingTemplate.phase,
      description: this.editingTemplate.description,
      link: this.editingTemplate.link
    };

    this.pmoService.updateTemplate(this.editingTemplate.id, payload).subscribe({
      next: (updated: any) => {
        const idx = this.templates.findIndex(t => t.id === updated.id);
        if (idx !== -1) {
          this.templates[idx] = {
            ...this.templates[idx],
            name: updated.name,
            category: updated.category,
            version: updated.version,
            owner: updated.owner,
            phase: updated.phase,
            description: updated.description,
            link: updated.link
          };
        }
        this.closeEditTemplateModal();
      },
      error: (err) => console.error('Erreur modification template:', err)
    });
  }

  // ✅ SUPPRESSION VIA API (soft delete)
  deleteTemplate(): void {
    if (!this.editingTemplate) return;

    if (!confirm(`Delete "${this.editingTemplate.name}"?`)) return;

    this.pmoService.deleteTemplate(this.editingTemplate.id).subscribe({
      next: () => {
        this.templates = this.templates.filter(t => t.id !== this.editingTemplate!.id);
        this.closeEditTemplateModal();
      },
      error: (err) => console.error('Erreur suppression template:', err)
    });
  }

  // === MODALS ===
  openNewTemplateModal(): void {
    this.newTemplate = { name: '', category: 'Plan', phase: '', owner: 'PMO', description: '', file: null };
    this.showNewTemplateModal = true;
  }

  closeNewTemplateModal(): void {
    this.showNewTemplateModal = false;
  }

  openEditTemplateModal(template: Template): void {
    this.editingTemplate = { ...template };
    this.showEditTemplateModal = true;
  }

  closeEditTemplateModal(): void {
    this.showEditTemplateModal = false;
    this.editingTemplate = null;
  }

  onFileSelected(event: any, isNew: boolean): void {
    const file = event.target.files?.[0];
    if (file) {
      if (file.size > 900 * 1024) {
        alert('File too large. Max 900 KB.');
        return;
      }
      if (isNew) {
        this.newTemplate.file = file;
      } else if (this.editingTemplate) {
        this.editingTemplate.file = file;
      }
    }
  }

  openTemplate(t: Template): void {
    if (t.link) window.open(t.link, '_blank');
  }

  get categoriesWithoutAll(): CategoryOption[] {
    return this.categories.filter(c => c.key !== 'All');
  }

  // ✅ Formatage de date depuis le backend (ISO → DD/MM/YY)
  private formatDate(dateStr: string | null): string {
    if (!dateStr) return '';
    const d = new Date(dateStr);
    if (isNaN(d.getTime())) return '';
    const day = String(d.getDate()).padStart(2, '0');
    const month = String(d.getMonth() + 1).padStart(2, '0');
    const year = String(d.getFullYear()).slice(2);
    return `${day}/${month}/${year}`;
  }
}