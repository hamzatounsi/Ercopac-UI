import { AfterViewInit, Component, ElementRef, HostListener, NgZone, OnDestroy, OnInit, ViewChild } from '@angular/core';
import { TranslateService } from '@ngx-translate/core';
import { ActivatedRoute, Router } from '@angular/router';
import { AuthService, LoginResponse } from 'src/app/core/auth/auth.service';
import { PreferencesService } from 'src/app/core/services/preferences.service';
import { APPLICATION_ICONS } from 'src/app/core/config/application-icons';
import { I18nService } from 'src/app/core/i18n/i18n.service';

type LoginMessageType = 'error' | 'success' | 'info';

/** Same value as auth.two-factor.trusted-device-days on the backend (only used in the hint text). */
const TRUSTED_DEVICE_DAYS = 30;

/** Errors after which the challenge is closed and the user must sign in again (backend TwoFactorException). */
const RESTART_ERRORS: Record<string, string> = {
  TWO_FACTOR_TOO_MANY_ATTEMPTS: 'login.twoFactor.tooManyAttempts',
  TWO_FACTOR_CHALLENGE_EXPIRED: 'login.twoFactor.expired',
  TWO_FACTOR_INVALID_CHALLENGE: 'login.twoFactor.invalidChallenge',
  TWO_FACTOR_TOO_MANY_RESENDS: 'login.twoFactor.tooManyResends'
};

/** Landing page copy (EN / FR). Used directly so no translation file has to be edited. */
const COPY: Record<string, { en: string; fr: string }> = {
  'nav.features': { en: 'Features', fr: 'Fonctionnalités' },
  'hero.p1': { en: 'Gantt planning, tracking and finance in one place', fr: 'Planning Gantt, suivi et finance au même endroit' },
  'hero.p2': { en: 'Role-based access for every team', fr: 'Accès par rôle pour chaque équipe' },
  'hero.p3': { en: 'Live dashboards and milestone follow-up', fr: 'Tableaux de bord en direct et suivi des jalons' },
  'chip.sync': { en: 'Live sync', fr: 'Synchro en direct' },
  'chip.track': { en: 'On track', fr: 'Dans les temps' },
  'slide.schedule.title': { en: 'Gantt planning', fr: 'Planning Gantt' },
  'slide.schedule.text': { en: 'Plan, sequence and baseline every project.', fr: 'Planifiez, enchaînez et figez chaque projet.' },
  'slide.tracker.title': { en: 'Activity tracker', fr: 'Suivi des activités' },
  'slide.tracker.text': { en: 'Follow progress, late tasks and milestones.', fr: 'Suivez avancement, retards et jalons.' },
  'slide.dashboard.title': { en: 'Project health', fr: 'Santé du projet' },
  'slide.dashboard.text': { en: 'Schedule, budget and cash flow at a glance.', fr: 'Planning, budget et trésorerie en un coup d’œil.' },
  'slide.resources.title': { en: 'Resources', fr: 'Ressources' },
  'slide.resources.text': { en: 'Assign teams and suppliers with confidence.', fr: 'Affectez équipes et fournisseurs en toute confiance.' },
  'modules.title': { en: 'Everything a project needs, connected', fr: 'Tout ce dont un projet a besoin, connecté' },
  'mod.schedule': { en: 'Schedule', fr: 'Planning' },
  'mod.tracker': { en: 'Tracker', fr: 'Suivi' },
  'mod.finance': { en: 'Finance', fr: 'Finance' },
  'mod.forecast': { en: 'Forecast', fr: 'Prévisions' },
  'mod.risks': { en: 'Risks', fr: 'Risques' },
  'mod.changes': { en: 'Change requests', fr: 'Demandes de changement' },
  'mod.actions': { en: 'Actions', fr: 'Actions' },
  'mod.milestones': { en: 'Milestones', fr: 'Jalons' },
  'mod.health': { en: 'Health', fr: 'Santé' },
  'mod.resources': { en: 'Resources', fr: 'Ressources' },
  'features.kicker': { en: 'The platform', fr: 'La plateforme' },
  'features.title': { en: 'Built to run complex projects end to end', fr: 'Conçu pour piloter des projets complexes de bout en bout' },
  'features.sub': { en: 'One connected workspace for planning, delivery, finance and control.', fr: 'Un espace connecté pour planifier, livrer, financer et contrôler.' },
  'f1.t': { en: 'Gantt planning', fr: 'Planning Gantt' },
  'f1.d': { en: 'Plan and sequence every activity with dependencies, working calendars, baselines and drag-and-drop scheduling.', fr: 'Planifiez chaque activité avec dépendances, calendriers de travail, baselines et glisser-déposer.' },
  'f2.t': { en: 'Live tracker', fr: 'Suivi en direct' },
  'f2.d': { en: 'Update progress in one click and spot late work instantly.', fr: 'Mettez à jour l’avancement en un clic et repérez les retards.' },
  'f3.t': { en: 'Finance & forecast', fr: 'Finance & prévisions' },
  'f3.d': { en: 'Budget, actual cost and forecast in a single view.', fr: 'Budget, coûts réels et prévisions dans une seule vue.' },
  'f4.t': { en: 'Risks & changes', fr: 'Risques & changements' },
  'f4.d': { en: 'Log risks and manage change requests with a clear trail.', fr: 'Suivez les risques et les changements avec traçabilité.' },
  'f5.t': { en: 'Role-aware access', fr: 'Accès par rôle' },
  'f5.d': { en: 'Everyone sees only what they need, securely separated per organisation.', fr: 'Chacun voit uniquement ce dont il a besoin, par organisation.' },
  'badge.available': { en: 'Available', fr: 'Disponible' },
  'badge.soon': { en: 'Coming soon', fr: 'Bientôt' },
  'apps.open': { en: 'Open', fr: 'Ouvrir' },
  'footer.rights': { en: 'All rights reserved.', fr: 'Tous droits réservés.' },
  'showcase.title': { en: 'Everything in One Workspace', fr: 'Tout dans un seul espace' },
'showcase.sub': { en: 'A Selection of Projectum Modules', fr: 'Une sélection de modules Projectum' },
};

interface LandingPreviewApp {
  key: string;
  name: string;
  group: string;
  icon: string;
  badge: string;
  enabled: boolean;
  selectedApp: string;
}

@Component({
  selector: 'app-login',
  templateUrl: './login.component.html',
  styleUrls: ['./login.component.scss']
})
export class LoginComponent implements OnInit, AfterViewInit, OnDestroy {
  @ViewChild('visual') visual?: ElementRef<HTMLElement>;
  @ViewChild('usernameInput') usernameInput?: ElementRef<HTMLInputElement>;
  @ViewChild('passwordInput') passwordInput?: ElementRef<HTMLInputElement>;
  @ViewChild('newPasswordInput') newPasswordInput?: ElementRef<HTMLInputElement>;
  @ViewChild('confirmPasswordInput') confirmPasswordInput?: ElementRef<HTMLInputElement>;
  @ViewChild('forgotEmailInput') forgotEmailInput?: ElementRef<HTMLInputElement>;
  @ViewChild('codeInput') codeInput?: ElementRef<HTMLInputElement>;

  username = '';
  password = '';
  msg = '';
  messageType: LoginMessageType = 'info';

  showPassword = false;
  selectedApp = '';

  forgotMode = false;
  forgotEmail = '';

  resetMode = false;
  resetToken = '';
  newPassword = '';
  confirmPassword = '';
  waitingApprovalMode = false;

  submitted = false;
  loading = false;
  forgotSubmitting = false;
  resetSubmitting = false;
  approvalChecking = false;

  // E-mail code step. The challenge id stays in memory only: a reload starts the sign-in again.
  twoFactorMode = false;
  challengeId = '';
  maskedEmail = '';
  code = '';
  codeMinutes = 10;
  resendSeconds = 0;
  verifying = false;
  resending = false;
  readonly trustedDeviceDays = TRUSTED_DEVICE_DAYS;
  private resendTimer?: ReturnType<typeof setInterval>;

  // ── Hero carousel ──────────────────────────────────────────
  /** Put the screenshots in src/assets/landing/ and edit this list (image + translation key). */
  readonly slides = [
    { image: 'assets/landing/PM1.jpeg', key: 'schedule' },
    { image: 'assets/landing/PM2.jpeg', key: 'tracker' },
    { image: 'assets/landing/PM3.jpeg', key: 'dashboard' },
    { image: 'assets/landing/PM4.jpeg', key: 'resources' },
     { image: 'assets/landing/PM5.jpeg', key: 'resources' },
  ];
  readonly modules = [
    { icon: 'calendar_month', key: 'mod.schedule' },
    { icon: 'fact_check', key: 'mod.tracker' },
    { icon: 'payments', key: 'mod.finance' },
    { icon: 'trending_up', key: 'mod.forecast' },
    { icon: 'warning', key: 'mod.risks' },
    { icon: 'contract_edit', key: 'mod.changes' },
    { icon: 'assignment_turned_in', key: 'mod.actions' },
    { icon: 'flag', key: 'mod.milestones' },
    { icon: 'monitoring', key: 'mod.health' },
    { icon: 'groups', key: 'mod.resources' }
  ];
  /** Duplicated so the CSS marquee loops without a gap. */
  readonly marquee = [...this.modules, ...this.modules];
  scrolled = false;
  private revealObserver?: IntersectionObserver;
  private cleanupFns: Array<() => void> = [];
  readonly slideDurationMs = 6000;
  activeSlide = 0;
  autoplayPaused = false;
  /** Changing this value recreates the progress bar so it restarts in sync with the timer. */
  barKey = 0;
  private slideTimer?: ReturnType<typeof setInterval>;
  private touchStartX = 0;

  landingPreviewApps: LandingPreviewApp[] = [
    {
      key: 'projectum',
      name: 'Projectum',
      group: 'Project Management',
      icon: APPLICATION_ICONS.projectum,
      badge: 'Available',
      enabled: true,
      selectedApp: 'Projectum'
    },
    {
      key: 'myDepartment',
      name: 'My Department',
      group: 'Department',
      icon: APPLICATION_ICONS.myDepartment,
      badge: 'Available',
      enabled: true,
      selectedApp: 'My Department'
    },
    {
      key: 'myCs',
      name: 'MY CS',
      group: 'Customer Success',
      icon: APPLICATION_ICONS.myCs,
      badge: 'Available',
      enabled: true,
      selectedApp: 'MY_CS'
    },
    {
      key: 'commandCenter',
      name: 'Command Center',
      group: 'Platform',
      icon: APPLICATION_ICONS.companyDashboard,
      badge: 'Coming soon',
      enabled: false,
      selectedApp: 'Command Center'
    },
    {
      key: 'myExpenses',
      name: 'My Expenses',
      group: 'Finance',
      icon: APPLICATION_ICONS.myExpenses,
      badge: 'Coming soon',
      enabled: false,
      selectedApp: 'My Expenses'
    },
    {
      key: 'myCrm',
      name: 'My CRM',
      group: 'CRM',
      icon: APPLICATION_ICONS.myCrm,
      badge: 'Coming soon',
      enabled: false,
      selectedApp: 'My CRM'
    },
    {
      key: 'myTicketing',
      name: 'My Ticketing',
      group: 'Support',
      icon: APPLICATION_ICONS.ticketing,
      badge: 'Coming soon',
      enabled: false,
      selectedApp: 'My Ticketing'
    }
  ];

  constructor(
    private auth: AuthService,
    private router: Router,
    private route: ActivatedRoute,
    private preferences: PreferencesService,
    private i18n: I18nService,
    private translate: TranslateService,
    private host: ElementRef<HTMLElement>,
    private zone: NgZone
  ) {}

  ngOnInit(): void {
    // A password reset link always wins over a session already stored in this browser
    const hasResetLink = !!this.route.snapshot?.queryParamMap?.has('token');
    if (hasResetLink) {
      this.auth.logout();
    }
    if (!hasResetLink && this.auth.isLoggedIn()) {
      // replaceUrl: the Back button must not land on the login page again and bounce forward
      void this.router.navigateByUrl(this.auth.getHomeRoute(), { replaceUrl: true });
      return;
    }

    this.startAutoplay();

    this.route.queryParams.subscribe(params => {
      if (params['token']) {
        this.resetMode = true;
        this.resetToken = params['token'];
        this.selectedApp = 'Projectum';
      }
      if (params['sessionExpired']) {
        // Open the sign-in dialog so the explanation is visible (it was set on the closed landing page)
        this.selectedApp = this.selectedApp || 'Projectum';
        this.setMessage(this.i18n.t('login.sessionExpired'), 'info');
      }
    });
  }

  selectApp(app: string): void {
    this.selectedApp = app;
    this.setMessage('', 'info');
    this.submitted = false;
    this.forgotMode = false;
    this.resetMode = false;
    this.waitingApprovalMode = false;
    this.leaveTwoFactor();
    this.password = '';
    setTimeout(() => this.usernameInput?.nativeElement.focus());
  }

  ngAfterViewInit(): void {
    this.setupReveal();
    this.setupParallax();
  }

  ngOnDestroy(): void {
    this.stopResendTimer();
    this.stopAutoplay();
    this.revealObserver?.disconnect();
    this.cleanupFns.forEach(fn => fn());
    this.cleanupFns = [];
  }

  // ── Landing helpers ────────────────────────────────────────
  /** Landing copy in the active language (EN fallback). */
  c(key: string): string {
    const entry = COPY[key];
    if (!entry) return key;
    const lang = (this.translate.currentLang || this.translate.defaultLang || 'en').toLowerCase();
    return lang.startsWith('fr') ? entry.fr : entry.en;
  }

  @HostListener('window:scroll')
  onWindowScroll(): void {
    const next = window.scrollY > 12;
    if (next !== this.scrolled) this.scrolled = next;
  }

  /** Cursor-following glow on the feature cards. */
  spot(event: MouseEvent): void {
    const el = event.currentTarget as HTMLElement;
    const rect = el.getBoundingClientRect();
    el.style.setProperty('--mx', `${event.clientX - rect.left}px`);
    el.style.setProperty('--my', `${event.clientY - rect.top}px`);
  }

  private setupReveal(): void {
    const items = Array.from(this.host.nativeElement.querySelectorAll<HTMLElement>('.reveal'));
    if (typeof IntersectionObserver === 'undefined' || this.reducedMotion) {
      items.forEach(el => el.classList.add('in'));
      return;
    }
    this.revealObserver = new IntersectionObserver(entries => {
      entries.forEach(entry => {
        if (entry.isIntersecting) {
          (entry.target as HTMLElement).classList.add('in');
          this.revealObserver?.unobserve(entry.target);
        }
      });
    }, { threshold: 0.12, rootMargin: '0px 0px -6% 0px' });
    items.forEach(el => this.revealObserver!.observe(el));
  }

  private setupParallax(): void {
    const el = this.visual?.nativeElement;
    if (!el || this.reducedMotion) return;
    this.zone.runOutsideAngular(() => {
      const move = (e: MouseEvent) => {
        const r = el.getBoundingClientRect();
        const x = (e.clientX - r.left) / r.width - 0.5;
        const y = (e.clientY - r.top) / r.height - 0.5;
        el.style.setProperty('--ry', `${x * 6}deg`);
        el.style.setProperty('--rx', `${-y * 5}deg`);
      };
      const leave = () => {
        el.style.setProperty('--ry', '0deg');
        el.style.setProperty('--rx', '0deg');
      };
      el.addEventListener('mousemove', move);
      el.addEventListener('mouseleave', leave);
      this.cleanupFns.push(() => {
        el.removeEventListener('mousemove', move);
        el.removeEventListener('mouseleave', leave);
      });
    });
  }

  // ── Carousel logic ─────────────────────────────────────────
  private get reducedMotion(): boolean {
    return typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
  }

  nextSlide(manual = false): void {
    this.activeSlide = (this.activeSlide + 1) % this.slides.length;
    this.barKey++;
    if (manual) this.restartAutoplay();
  }

  prevSlide(): void {
    this.activeSlide = (this.activeSlide - 1 + this.slides.length) % this.slides.length;
    this.barKey++;
    this.restartAutoplay();
  }

  goToSlide(index: number): void {
    this.activeSlide = index;
    this.barKey++;
    this.restartAutoplay();
  }
pos(i: number): 'prev' | 'active' | 'next' | 'hidden' {
  const n = this.slides.length;
  let d = i - this.activeSlide;
  if (d > n / 2) d -= n;
  if (d < -n / 2) d += n;
  return d === 0 ? 'active' : d === -1 ? 'prev' : d === 1 ? 'next' : 'hidden';
}

onImgError(e: Event): void {
  (e.target as HTMLImageElement).style.display = 'none';
}
  pauseAutoplay(): void {
    this.autoplayPaused = true;
    this.stopAutoplay();
  }

  resumeAutoplay(): void {
    this.autoplayPaused = false;
    this.barKey++;
    this.startAutoplay();
  }

  private startAutoplay(): void {
    this.stopAutoplay();
    if (this.reducedMotion || this.slides.length < 2) return;
    this.slideTimer = setInterval(() => this.nextSlide(), this.slideDurationMs);
  }

  private stopAutoplay(): void {
    if (this.slideTimer) {
      clearInterval(this.slideTimer);
      this.slideTimer = undefined;
    }
  }

  private restartAutoplay(): void {
    if (!this.autoplayPaused) this.startAutoplay();
  }

  onTouchStart(e: TouchEvent): void {
    this.touchStartX = e.changedTouches[0].clientX;
  }

  onTouchEnd(e: TouchEvent): void {
    const dx = e.changedTouches[0].clientX - this.touchStartX;
    if (Math.abs(dx) < 40) return;
    if (dx < 0) this.nextSlide(true);
    else this.prevSlide();
  }

  @HostListener('document:keydown', ['$event'])
  onCarouselKey(e: KeyboardEvent): void {
    const tag = (e.target as HTMLElement | null)?.tagName ?? '';
    if (this.selectedApp || ['INPUT', 'TEXTAREA', 'SELECT'].includes(tag)) return;
    if (e.key === 'ArrowRight') this.nextSlide(true);
    else if (e.key === 'ArrowLeft') this.prevSlide();
  }

  // ── Authentication (unchanged) ─────────────────────────────
  submit(): void {
    if (this.loading) {
      return;
    }

    this.submitted = true;
    this.setMessage('', 'info');

    // Password managers can populate the DOM after Angular's initial change detection.
    this.username = this.usernameInput?.nativeElement.value || this.username;
    this.password = this.passwordInput?.nativeElement.value || this.password;
    const username = this.username.trim();

    if (!username || !this.password) {
      this.setMessage(this.i18n.t('login.enterEmailPassword'), 'error');
      return;
    }

    this.loading = true;
    this.auth.login(username, this.password).subscribe({
      next: res => {
        this.loading = false;

        if (res.passwordResetRequired) {
          this.forgotEmail = username;
          this.setMessage(this.i18n.server(res.message, 'login.passwordResetRequired'), 'info');

          if (res.resetStatus === 'APPROVED' && res.resetToken) {
            this.resetMode = true;
            this.forgotMode = false;
            this.waitingApprovalMode = false;
            this.resetToken = res.resetToken;
          } else {
            this.forgotMode = true;
            this.waitingApprovalMode = true;
          }

          return;
        }

        if (res.twoFactorRequired && res.challengeId) {
          this.startTwoFactor(res);
          return;
        }

        this.completeLogin();
      },
      error: err => {
        this.loading = false;

        const errorText =
          err?.error?.message ||
          err?.error?.error ||
          err?.message ||
          '';

        if (errorText.includes('PASSWORD_RESET_REQUIRED')) {
          this.forgotEmail = username;
          this.checkResetApproval();
          return;
        }

        if (err?.error?.code === 'TWO_FACTOR_TOO_MANY_CHALLENGES') {
          this.setMessage(this.i18n.t('login.twoFactor.tooManyChallenges'), 'error');
          return;
        }

        if (err?.status === 503) {
          this.setMessage(this.i18n.t('login.twoFactor.sendFailed'), 'error');
          return;
        }

        if (err?.status === 429) {
          this.setMessage(this.i18n.server(errorText, 'login.tooManyAttempts'), 'error');
          return;
        }

        if (err?.status === 401) {
          this.setMessage(this.i18n.t('login.invalidCredentials'), 'error');
        } else {
          this.setMessage(this.i18n.error(err, 'errors.UNKNOWN'), 'error');
        }
      }
    });
  }

  submitCode(): void {
    if (this.verifying) {
      return;
    }

    this.code = this.codeInput?.nativeElement.value || this.code;
    const code = this.codeDigits;
    if (code.length !== 6) {
      this.setMessage(this.i18n.t('login.twoFactor.enterCode'), 'error');
      return;
    }

    this.verifying = true;
    this.setMessage('', 'info');
    this.auth.verifyTwoFactor(this.challengeId, code).subscribe({
      next: () => {
        this.verifying = false;
        this.leaveTwoFactor();
        this.completeLogin();
      },
      error: err => {
        this.verifying = false;
        this.handleTwoFactorError(err);
      }
    });
  }

  resendCode(): void {
    if (this.resending || this.resendSeconds > 0) {
      return;
    }

    this.resending = true;
    this.auth.resendTwoFactorCode(this.challengeId).subscribe({
      next: res => {
        this.resending = false;
        this.code = '';
        this.codeMinutes = this.minutes(res.codeExpiresInSeconds);
        this.startResendCountdown(res.resendAvailableInSeconds);
        this.setMessage(this.i18n.t('login.twoFactor.codeResent'), 'success');
        this.focusCode();
      },
      error: err => {
        this.resending = false;
        this.handleTwoFactorError(err);
      }
    });
  }

  backFromTwoFactor(): void {
    this.leaveTwoFactor();
    this.setMessage('', 'info');
    setTimeout(() => this.usernameInput?.nativeElement.focus());
  }

  /** Digits only, so a pasted "123 456" still works. */
  get codeDigits(): string {
    return (this.code || '').replace(/\D/g, '').slice(0, 6);
  }

  togglePasswordVisibility(): void {
    this.showPassword = !this.showPassword;
  }

  openForgotPassword(): void {
    this.forgotMode = true;
    this.forgotEmail = this.username.trim();
    this.setMessage('', 'info');
  }

  backToLogin(): void {
    this.forgotMode = false;
    this.setMessage('', 'info');
  }

  submitResetPassword(): void {
    if (this.resetSubmitting) {
      return;
    }

    this.setMessage('', 'info');
    this.newPassword = this.newPasswordInput?.nativeElement.value || this.newPassword;
    this.confirmPassword = this.confirmPasswordInput?.nativeElement.value || this.confirmPassword;

    if (this.newPassword.length < 8 || this.confirmPassword.length < 8) {
      this.setMessage(this.i18n.t('errors.VALIDATION_ERROR'), 'error');
      return;
    }

    if (this.newPassword !== this.confirmPassword) {
      this.setMessage(this.i18n.t('login.passwordsDoNotMatch'), 'error');
      return;
    }

    this.resetSubmitting = true;
    this.auth.resetPassword(this.resetToken, this.newPassword).subscribe({
      next: res => {
        this.resetSubmitting = false;
        this.setMessage(this.i18n.server(res.message, 'login.passwordUpdated'), 'success');
        this.resetMode = false;
        this.forgotMode = false;
        this.waitingApprovalMode = false;
        this.selectedApp = 'Projectum';
        this.username = this.forgotEmail || this.username;
        this.password = '';
        this.newPassword = '';
        this.confirmPassword = '';
        this.resetToken = '';
        void this.router.navigate([], { relativeTo: this.route, queryParams: { token: null }, queryParamsHandling: 'merge', replaceUrl: true });
      },
      error: err => {
        this.resetSubmitting = false;
        this.setMessage(this.i18n.error(err, 'login.couldNotResetPassword'), 'error');
      }
    });
  }

  submitForgotPassword(): void {
    if (this.forgotSubmitting) {
      return;
    }

    this.setMessage('', 'info');
    this.forgotEmail = this.forgotEmailInput?.nativeElement.value || this.forgotEmail;

    if (!this.forgotEmail.trim()) {
      this.setMessage(this.i18n.t('login.enterEmailForReset'), 'error');
      return;
    }

    this.forgotSubmitting = true;
    this.auth.requestPasswordReset(this.forgotEmail.trim()).subscribe({
      next: res => {
        this.forgotSubmitting = false;
        this.setMessage(this.i18n.server(res.message, 'login.passwordResetRequestSent'), 'success');
        this.waitingApprovalMode = true;
      },
      error: err => {
        this.forgotSubmitting = false;
        this.setMessage(this.i18n.error(err, 'login.couldNotSendReset'), 'error');
      }
    });
  }

  checkResetApproval(): void {
    if (this.approvalChecking) {
      return;
    }

    this.setMessage('', 'info');

    this.approvalChecking = true;
    this.auth.checkApprovedReset(this.forgotEmail.trim()).subscribe({
      next: res => {
        this.approvalChecking = false;
        this.setMessage(this.i18n.server(res.message, 'login.resetStatusChecked'), 'info');

        if (res.approved && res.token) {
          this.resetMode = true;
          this.forgotMode = false;
          this.waitingApprovalMode = false;
          this.resetToken = res.token;
          return;
        }

        this.waitingApprovalMode = true;
      },
      error: err => {
        this.approvalChecking = false;
        this.setMessage(this.i18n.error(err, 'login.couldNotCheckApproval'), 'error');
      }
    });
  }

  get usernameInvalid(): boolean {
    return this.submitted && !this.username.trim();
  }

  get passwordInvalid(): boolean {
    return this.submitted && !this.password;
  }

  private completeLogin(): void {
    if (this.auth.getRoles().length === 0) {
      this.setMessage(this.i18n.t('login.noRole'), 'error');
      return;
    }
    this.preferences.loadFromServer();
    const destination = this.auth.getHomeRoute();
    this.setMessage(this.i18n.t('login.openingWorkspace'), 'success');
    setTimeout(() => this.router.navigateByUrl(destination), 350);
  }

  private startTwoFactor(res: LoginResponse): void {
    this.twoFactorMode = true;
    this.challengeId = res.challengeId || '';
    this.maskedEmail = res.maskedEmail || '';
    this.code = '';
    // The password is not needed any more
    this.password = '';
    this.submitted = false;
    this.codeMinutes = this.minutes(res.codeExpiresInSeconds);
    this.startResendCountdown(res.resendAvailableInSeconds);
    this.setMessage(this.i18n.t('login.twoFactor.codeSent'), 'info');
    this.focusCode();
  }

  private handleTwoFactorError(err: any): void {
    const code: string = err?.error?.code || '';

    if (code === 'TWO_FACTOR_INVALID_CODE') {
      this.code = '';
      this.setMessage(this.i18n.t('login.twoFactor.invalidCode', { remaining: err.error.attemptsRemaining ?? 0 }), 'error');
      this.focusCode();
      return;
    }

    if (code === 'TWO_FACTOR_RESEND_TOO_SOON') {
      const seconds = Number(err.error.retryAfterSeconds) || 60;
      this.startResendCountdown(seconds);
      this.setMessage(this.i18n.t('login.twoFactor.resendTooSoon', { seconds }), 'error');
      return;
    }

    if (RESTART_ERRORS[code]) {
      this.restartSignIn(RESTART_ERRORS[code]);
      return;
    }

    // Too many failed logins (wrong codes count too): the account is temporarily locked
    if (err?.status === 429) {
      this.restartSignIn('login.tooManyAttempts');
      return;
    }

    if (err?.status === 503) {
      this.setMessage(this.i18n.t('login.twoFactor.sendFailed'), 'error');
      return;
    }

    // Account deactivated or organisation suspended while the code was pending
    if (err?.status === 403) {
      this.restartSignIn('login.invalidCredentials');
      return;
    }

    this.setMessage(this.i18n.error(err, 'login.twoFactor.verifyFailed'), 'error');
  }

  private restartSignIn(messageKey: string): void {
    this.leaveTwoFactor();
    this.setMessage(this.i18n.t(messageKey), 'error');
  }

  private leaveTwoFactor(): void {
    this.twoFactorMode = false;
    this.challengeId = '';
    this.maskedEmail = '';
    this.code = '';
    this.stopResendTimer();
  }

  private startResendCountdown(seconds: number | null | undefined): void {
    this.stopResendTimer();
    this.resendSeconds = Math.max(0, Math.ceil(Number(seconds) || 0));
    if (this.resendSeconds === 0) {
      return;
    }
    this.resendTimer = setInterval(() => {
      this.resendSeconds = Math.max(0, this.resendSeconds - 1);
      if (this.resendSeconds === 0) {
        this.stopResendTimer();
      }
    }, 1000);
  }

  private stopResendTimer(): void {
    if (this.resendTimer) {
      clearInterval(this.resendTimer);
      this.resendTimer = undefined;
    }
    this.resendSeconds = 0;
  }

  private minutes(seconds: number | null | undefined): number {
    return Math.max(1, Math.ceil((Number(seconds) || 600) / 60));
  }

  private focusCode(): void {
    setTimeout(() => this.codeInput?.nativeElement.focus());
  }

  private setMessage(message: string, type: LoginMessageType): void {
    this.msg = message;
    this.messageType = type;
  }
}