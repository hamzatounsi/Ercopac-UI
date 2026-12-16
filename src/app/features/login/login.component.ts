import { Component, ElementRef, OnDestroy, ViewChild } from '@angular/core';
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
export class LoginComponent implements OnDestroy {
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
    private i18n: I18nService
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

  ngOnDestroy(): void {
    this.stopResendTimer();
  }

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
