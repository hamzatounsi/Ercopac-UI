import { Component, Input, OnDestroy, OnInit } from '@angular/core';
import { Location, NgIf } from '@angular/common';
import { TranslateModule } from '@ngx-translate/core';
import { NavigationEnd, Router } from '@angular/router';
import { Subscription } from 'rxjs';

@Component({
  selector: 'app-nav-buttons',
  standalone: true,
  imports: [NgIf, TranslateModule],
  template: `
    <button *ngIf="showBack && !isHome" type="button" class="nav-btn" (click)="back()"
            [title]="backLabel === 'Portfolio' ? 'common.backToWorkspace' : 'common.backToPrevious' | translate"
            [attr.aria-label]="backLabel">
      <span class="material-symbols-outlined" aria-hidden="true">{{ backIcon }}</span>
      <span class="nav-label">{{ backLabel }}</span>
    </button>
    <button *ngIf="showWorkspaces" type="button" class="nav-btn" (click)="workspace()"
            [title]="'common.backToWorkspace' | translate"
            [attr.aria-label]="'common.workspaces' | translate">
      <span class="material-symbols-outlined" aria-hidden="true">apps</span>
      <span class="nav-label">{{ 'common.workspaces' | translate }}</span>
    </button>
  `,
  styles: [`
    :host { display:inline-flex; align-items:center; gap:8px; flex-shrink:0; }
    .nav-btn { display:inline-flex; align-items:center; gap:6px; height:34px; padding:0 12px; border:1px solid var(--pm-border);
      border-radius:var(--pm-radius); box-shadow:var(--pm-shadow-xs); transition:background-color var(--pm-duration-fast) var(--pm-ease), border-color var(--pm-duration-fast) var(--pm-ease); background:var(--pm-surface); color:var(--pm-text); font:inherit; font-size:13px; font-weight:600; cursor:pointer; white-space:nowrap; }
    .nav-btn:hover { background:var(--pm-surface-muted); border-color:var(--pm-border-strong); color:var(--pm-text); }
    @media (max-width: 640px) { :host { gap:6px; } .nav-btn { width:34px; padding:0; justify-content:center; } .nav-label { display:none; } }
    .nav-btn .material-symbols-outlined { font-size:17px; }
  `]
})
export class AppNavButtonsComponent implements OnInit, OnDestroy {
  @Input() homes: string[] = [];
  @Input() showBack = true;
  @Input() showWorkspaces = true;

  // ✅ NOUVEAUX INPUTS
  @Input() backLabel = 'Back';              // Texte du bouton ("Back" ou "Portfolio")
  @Input() backIcon = 'arrow_back';         // Icône Material Symbols
  @Input() backTo: string | null = null;    // Route forcée (si null → comportement historique)

  isHome = false;
  private sub?: Subscription;

  constructor(private router: Router, private location: Location) {}

  ngOnInit(): void {
    this.update();
    this.sub = this.router.events.subscribe(event => {
      if (event instanceof NavigationEnd) this.update();
    });
  }

  ngOnDestroy(): void {
    this.sub?.unsubscribe();
  }

  back(): void {
    // ✅ Si backTo est défini → navigation directe vers cette route
    if (this.backTo) {
      void this.router.navigateByUrl(this.backTo);
      return;
    }

    // Comportement original : retour historique ou fallback vers homes[0]
    const navigationId = (history.state as { navigationId?: number } | null)?.navigationId ?? 1;
    if (navigationId > 1) {
      this.location.back();
    } else {
      void this.router.navigateByUrl(this.homes[0] || '/workspace');
    }
  }

  workspace(): void {
    void this.router.navigate(['/workspace']);
  }

  private update(): void {
    const path = this.router.url.split(/[?#]/)[0].replace(/\/$/, '');
    this.isHome = this.homes.some(home => home.replace(/\/$/, '') === path);
  }
}