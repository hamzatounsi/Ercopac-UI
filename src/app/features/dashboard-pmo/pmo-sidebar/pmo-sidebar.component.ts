import { Component, OnInit } from '@angular/core';
import { Router } from '@angular/router';
import { PmoService } from '../services/pmo.service';
import { CommonModule } from '@angular/common';
interface NavItem {
  key: string;
  icon: string;
  title: string;
  subtitle: string;
  badge?: string;
}

@Component({
  selector: 'app-pmo-sidebar',
    standalone: true,                                    // ✅ AJOUT
  imports: [CommonModule],
  template: `
    <aside class="pmo-side">
      <div class="pmo-brand">
        <strong>PMO</strong>
      </div>

      <a *ngFor="let item of items"
         [class.active]="isActive(item.key)"
         (click)="go(item.key)">
        <span class="icon">{{ item.icon }}</span>
        <div class="label">
          <strong>{{ item.title }}</strong>
          <small>{{ item.subtitle }}</small>
        </div>
        <span class="badge" *ngIf="item.badge">{{ item.badge }}</span>
      </a>
    </aside>
  `,
  styles: [`
    :host { display: flex; }
    .pmo-side {
      width: 250px;
      background: #fff;
      border-right: 1px solid var(--pm-border, #e2e8f0);
      padding: 16px 12px;
      flex-shrink: 0;
    }
    .pmo-brand {
      padding: 8px 12px 16px;
      strong {
        font-size: 13px;
        font-weight: 950;
        color: var(--pm-text-muted, #64748b);
        letter-spacing: 0.08em;
        text-transform: uppercase;
      }
    }
    a {
      display: flex;
      align-items: center;
      gap: 10px;
      padding: 10px 12px;
      border-radius: 10px;
      cursor: pointer;
      margin-bottom: 2px;
      border-left: 3px solid transparent;
      transition: background 0.15s ease;
      .icon { font-size: 18px; flex-shrink: 0; }
      .label {
        flex: 1;
        min-width: 0;
        strong { display: block; font-size: 13px; font-weight: 800; color: var(--pm-text, #172033); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
        small { display: block; font-size: 11px; color: var(--pm-text-muted, #64748b); margin-top: 1px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
      }
      .badge {
        background: var(--pm-primary-soft, #e8f1fb);
        color: var(--pm-primary, #285f93);
        padding: 2px 8px;
        border-radius: 999px;
        font-size: 10px;
        font-weight: 800;
        flex-shrink: 0;
      }
      &:hover { background: var(--pm-surface-muted, #f8fafc); }
      &.active {
        background: var(--pm-primary-soft, #e8f1fb);
        border-left-color: var(--pm-primary, #285f93);
        .label strong { color: var(--pm-primary, #285f93); }
      }
    }
  `]
})
export class PmoSidebarComponent implements OnInit {
  items: NavItem[] = [
    { key: 'portfolio-health', icon: '🩺', title: 'Portfolio health', subtitle: 'Schedule · finance · risks' },
    { key: 'my-process',       icon: '📋', title: '1. My process',    subtitle: 'Phases, gates & steps', badge: '0 phases' },
    { key: 'my-templates',     icon: '📁', title: '2. My templates',  subtitle: 'Documents & checklists', badge: '0' },
    { key: 'lessons-learned',  icon: '💡', title: '3. Lessons learned', subtitle: 'What went well / to improve', badge: '0' }
  ];

  constructor(
    private router: Router,
    private pmoService: PmoService  // ✅ AJOUT
  ) {}

  ngOnInit(): void {
    this.loadBadges();
  }

  // ✅ Chargement des vrais comptes depuis la base
  loadBadges(): void {
    // Phases
    this.pmoService.getPhases().subscribe({
      next: (phases) => {
        const idx = this.items.findIndex(i => i.key === 'my-process');
        if (idx !== -1) {
          this.items[idx].badge = `${phases.length} phase${phases.length > 1 ? 's' : ''}`;
        }
      },
      error: () => {}
    });

    // Templates
    this.pmoService.getTemplates().subscribe({
      next: (templates) => {
        const idx = this.items.findIndex(i => i.key === 'my-templates');
        if (idx !== -1) {
          this.items[idx].badge = String(templates.length);
        }
      },
      error: () => {}
    });

    // Lessons
    this.pmoService.getLessons().subscribe({
      next: (lessons) => {
        const idx = this.items.findIndex(i => i.key === 'lessons-learned');
        if (idx !== -1) {
          this.items[idx].badge = String(lessons.length);
        }
      },
      error: () => {}
    });
  }

  isActive(key: string): boolean {
    return this.router.url.includes(key);
  }

  go(key: string): void {
    this.router.navigate(['/pmo', key]);
  }
}