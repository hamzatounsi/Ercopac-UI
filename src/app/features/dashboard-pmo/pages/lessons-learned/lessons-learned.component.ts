import { Component, OnInit } from '@angular/core';
import { PmoService } from '../../services/pmo.service';

interface Lesson {
  id: number;
  title: string;
  date: string;
  type: 'Went well' | 'To improve';
  category: string;
  phase: string;
  whatHappened: string;
  rootCause: string;
  recommendation: string;
  owner: string;
  status: 'Open' | 'Action defined' | 'Closed';
}

@Component({
  selector: 'app-lessons-learned',
  templateUrl: './lessons-learned.component.html',
  styleUrls: ['./lessons-learned.component.scss']
})
export class LessonsLearnedComponent implements OnInit {
  lessons: Lesson[] = [];
  loading = false;

  categories = ['Quality', 'Customer', 'Cost', 'Supplier', 'Schedule', 'Team'];
  phases = ['Initiation', 'Planning', 'Execution', 'Monitoring', 'Closing'];
  owners = ['PM', 'Quality', 'Finance', 'Procurement', 'Engineering'];
  statuses = ['Open', 'Action defined', 'Closed'];

  searchQuery = '';
  typeFilter = '';
  categoryFilter = '';
  statusFilter = '';

  showNewLessonModal = false;
  showEditLessonModal = false;
  editingLesson: Lesson | null = null;

  newLesson: any = {};

  constructor(private pmoService: PmoService) {}

  ngOnInit(): void {
    this.loadLessons();
  }

  loadLessons(): void {
    this.loading = true;
    this.pmoService.getLessons().subscribe({
      next: (lessons: any[]) => {
        this.lessons = lessons.map(l => ({
          id: l.id,
          title: l.title,
          date: this.formatDate(l.date),
          type: l.type,
          category: l.category,
          phase: l.phase,
          whatHappened: l.whatHappened,
          rootCause: l.rootCause,
          recommendation: l.recommendation,
          owner: l.owner,
          status: l.status
        }));
        this.loading = false;
      },
      error: (err) => {
        console.error('Erreur chargement lessons:', err);
        this.lessons = [];
        this.loading = false;
      }
    });
  }

  get filteredLessons(): Lesson[] {
    return this.lessons.filter(l => {
      const okType = !this.typeFilter || l.type === this.typeFilter;
      const okCat = !this.categoryFilter || l.category === this.categoryFilter;
      const okStatus = !this.statusFilter || l.status === this.statusFilter;
      const q = this.searchQuery.toLowerCase();
      const okSearch = !q ||
        l.title.toLowerCase().includes(q) ||
        l.whatHappened.toLowerCase().includes(q) ||
        l.recommendation.toLowerCase().includes(q);
      return okType && okCat && okStatus && okSearch;
    });
  }

  get lessonsCount(): number { return this.filteredLessons.length; }
  get wentWellCount(): number { return this.filteredLessons.filter(l => l.type === 'Went well').length; }
  get toImproveCount(): number { return this.filteredLessons.filter(l => l.type === 'To improve').length; }
  get openActionsCount(): number { return this.filteredLessons.filter(l => l.status !== 'Closed').length; }

  get mostCommonCategory(): string {
    const counts: Record<string, number> = {};
    this.filteredLessons.filter(l => l.type === 'To improve').forEach(l => {
      counts[l.category] = (counts[l.category] || 0) + 1;
    });
    const top = Object.entries(counts).sort((a, b) => b[1] - a[1])[0];
    return top ? `${top[0]} (${top[1]})` : '—';
  }

  // === CRUD ===
  saveNewLesson(): void {
    if (!this.newLesson.title?.trim()) return;

    const payload = {
      title: this.newLesson.title,
      date: this.newLesson.date || this.todayISO(),
      type: this.newLesson.type || 'To improve',
      category: this.newLesson.category || 'Quality',
      phase: this.newLesson.phase || '',
      whatHappened: this.newLesson.what || '',
      rootCause: this.newLesson.cause || '',
      recommendation: this.newLesson.rec || '',
      owner: this.newLesson.owner || 'PM',
      status: this.newLesson.status || 'Open'
    };

    this.pmoService.createLesson(payload).subscribe({
      next: (created: any) => {
        this.lessons.unshift({
          id: created.id,
          title: created.title,
          date: this.formatDate(created.date),
          type: created.type,
          category: created.category,
          phase: created.phase,
          whatHappened: created.whatHappened,
          rootCause: created.rootCause,
          recommendation: created.recommendation,
          owner: created.owner,
          status: created.status
        });
        this.closeNewLessonModal();
      },
      error: (err) => console.error('Erreur création lesson:', err)
    });
  }

  saveEditLesson(): void {
    if (!this.editingLesson) return;

    const payload = {
      title: this.editingLesson.title,
      date: this.parseDate(this.editingLesson.date),
      type: this.editingLesson.type,
      category: this.editingLesson.category,
      phase: this.editingLesson.phase,
      whatHappened: this.editingLesson.whatHappened,
      rootCause: this.editingLesson.rootCause,
      recommendation: this.editingLesson.recommendation,
      owner: this.editingLesson.owner,
      status: this.editingLesson.status
    };

    this.pmoService.updateLesson(this.editingLesson.id, payload).subscribe({
      next: (updated: any) => {
        const idx = this.lessons.findIndex(l => l.id === updated.id);
        if (idx !== -1) {
          this.lessons[idx] = {
            ...this.lessons[idx],
            ...updated,
            date: this.formatDate(updated.date)
          };
        }
        this.closeEditLessonModal();
      },
      error: (err) => console.error('Erreur modification lesson:', err)
    });
  }

  deleteLesson(): void {
    if (!this.editingLesson) return;
    if (!confirm(`Delete "${this.editingLesson.title}"?`)) return;

    this.pmoService.deleteLesson(this.editingLesson.id).subscribe({
      next: () => {
        this.lessons = this.lessons.filter(l => l.id !== this.editingLesson!.id);
        this.closeEditLessonModal();
      },
      error: (err) => console.error('Erreur suppression lesson:', err)
    });
  }

  // === MODALS ===
  openNewLessonModal(): void {
    this.newLesson = {
      title: '', date: this.todayISO(), type: 'To improve',
      category: 'Quality', phase: '', owner: 'PM',
      what: '', cause: '', rec: '', status: 'Open'
    };
    this.showNewLessonModal = true;
  }

  closeNewLessonModal(): void { this.showNewLessonModal = false; }

  openEditLessonModal(lesson: Lesson): void {
    this.editingLesson = { ...lesson };
    this.showEditLessonModal = true;
  }

  closeEditLessonModal(): void {
    this.showEditLessonModal = false;
    this.editingLesson = null;
  }

  // === HELPERS ===
  typeClass(t: string): string { return t === 'Went well' ? 'type-good' : 'type-improve'; }
  statusClass(s: string): string {
    if (s === 'Closed') return 'status-closed';
    if (s === 'Open') return 'status-open';
    return 'status-action';
  }

  todayISO(): string {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
  }

  private formatDate(dateStr: string | null): string {
    if (!dateStr) return '';
    const d = new Date(dateStr);
    if (isNaN(d.getTime())) return dateStr;
    return `${String(d.getDate()).padStart(2,'0')}/${String(d.getMonth()+1).padStart(2,'0')}/${String(d.getFullYear()).slice(2)}`;
  }

  private parseDate(dateStr: string): string {
    // Convertit DD/MM/YY → ISO pour le backend
    if (!dateStr) return this.todayISO();
    const parts = dateStr.split('/');
    if (parts.length === 3) {
      const year = parseInt(parts[2]) < 50 ? 2000 + parseInt(parts[2]) : 1900 + parseInt(parts[2]);
      return `${year}-${parts[1]}-${parts[0]}`;
    }
    return dateStr;
  }
}