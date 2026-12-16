import { HttpErrorResponse } from '@angular/common/http';
import { ComponentFixture, TestBed, discardPeriodicTasks, fakeAsync, flush, tick } from '@angular/core/testing';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
import { of, throwError } from 'rxjs';
import { AuthService, LoginResponse } from 'src/app/core/auth/auth.service';
import { translateTestingModule } from 'src/app/core/i18n/translate-testing';
import { PreferencesService } from 'src/app/core/services/preferences.service';
import { LoginComponent } from './login.component';

describe('LoginComponent e-mail code step', () => {
  let fixture: ComponentFixture<LoginComponent>;
  let component: LoginComponent;
  let auth: jasmine.SpyObj<AuthService>;
  let router: jasmine.SpyObj<Router>;

  beforeEach(async () => {
    auth = jasmine.createSpyObj<AuthService>('AuthService', [
      'login', 'verifyTwoFactor', 'resendTwoFactorCode', 'isLoggedIn', 'getRoles', 'getHomeRoute'
    ]);
    auth.isLoggedIn.and.returnValue(false);
    auth.getRoles.and.returnValue(['EMPLOYEE']);
    auth.getHomeRoute.and.returnValue('/workspace');
    router = jasmine.createSpyObj<Router>('Router', ['navigateByUrl']);

    await TestBed.configureTestingModule({
      declarations: [LoginComponent],
      imports: [FormsModule, translateTestingModule()],
      providers: [
        { provide: AuthService, useValue: auth },
        { provide: Router, useValue: router },
        { provide: ActivatedRoute, useValue: { queryParams: of({}) } },
        { provide: PreferencesService, useValue: jasmine.createSpyObj('PreferencesService', ['loadFromServer']) }
      ]
    }).compileComponents();

    fixture = TestBed.createComponent(LoginComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
    component.selectedApp = 'Projectum';
    component.username = 'sara@example.com';
    component.password = 'secret';
  });

  it('shows the code step instead of opening the workspace when a code is required', fakeAsync(() => {
    auth.login.and.returnValue(of(challenge()));

    component.submit();
    fixture.detectChanges();
    tick();

    const page: HTMLElement = fixture.nativeElement;
    expect(component.twoFactorMode).toBeTrue();
    expect(component.password).toBe('');
    expect(page.querySelector('[data-testid="two-factor-form"]')).not.toBeNull();
    expect(page.querySelector('#password')).toBeNull();
    expect(page.textContent).toContain('We sent a 6-digit code to s***@example.com.');
    expect(page.textContent).toContain('Check your e-mail');
    expect(router.navigateByUrl).not.toHaveBeenCalled();
    discardPeriodicTasks();
  }));

  it('submits password-manager values even when Angular did not receive an input event', fakeAsync(() => {
    fixture.detectChanges();
    component.username = '';
    component.password = '';
    const page: HTMLElement = fixture.nativeElement;
    (page.querySelector('#username') as HTMLInputElement).value = 'sara@example.com';
    (page.querySelector('#password') as HTMLInputElement).value = ' secret ';
    auth.login.and.returnValue(of(challenge()));

    component.submit();

    expect(auth.login).toHaveBeenCalledWith('sara@example.com', ' secret ');
    tick();
    discardPeriodicTasks();
  }));

  it('opens the workspace directly for a trusted browser', fakeAsync(() => {
    auth.login.and.returnValue(of({ ...challenge(), token: 'jwt', twoFactorRequired: false, challengeId: null }));

    component.submit();
    tick(350);

    expect(component.twoFactorMode).toBeFalse();
    expect(router.navigateByUrl).toHaveBeenCalledWith('/workspace');
  }));

  it('verifies a pasted code and then opens the workspace', fakeAsync(() => {
    startCodeStep();
    auth.verifyTwoFactor.and.returnValue(of({ ...challenge(), token: 'jwt', twoFactorRequired: false }));

    component.code = '123 456';
    component.submitCode();
    tick(350);

    expect(auth.verifyTwoFactor).toHaveBeenCalledWith('challenge-1', '123456');
    expect(component.twoFactorMode).toBeFalse();
    expect(router.navigateByUrl).toHaveBeenCalledWith('/workspace');
  }));

  it('does not call the server for an incomplete code', fakeAsync(() => {
    startCodeStep();

    component.code = '123';
    component.submitCode();

    expect(auth.verifyTwoFactor).not.toHaveBeenCalled();
    expect(component.msg).toBe('Enter the 6-digit code from the e-mail.');
    discardPeriodicTasks();
  }));

  it('keeps the code step and shows the attempts left after a wrong code', fakeAsync(() => {
    startCodeStep();
    auth.verifyTwoFactor.and.returnValue(apiError(400, { code: 'TWO_FACTOR_INVALID_CODE', attemptsRemaining: 3 }));

    component.code = '000000';
    component.submitCode();
    tick();

    expect(component.twoFactorMode).toBeTrue();
    expect(component.code).toBe('');
    expect(component.msg).toBe('Incorrect code. Attempts left: 3.');
    discardPeriodicTasks();
  }));

  it('goes back to the password form when the code expired or too many were wrong', fakeAsync(() => {
    startCodeStep();
    auth.verifyTwoFactor.and.returnValue(apiError(410, { code: 'TWO_FACTOR_CHALLENGE_EXPIRED' }));
    component.code = '123456';
    component.submitCode();
    tick();
    expect(component.twoFactorMode).toBeFalse();
    expect(component.challengeId).toBe('');
    expect(component.msg).toBe('The code has expired. Please sign in again.');

    startCodeStep();
    auth.verifyTwoFactor.and.returnValue(apiError(429, { code: 'TWO_FACTOR_TOO_MANY_ATTEMPTS' }));
    component.code = '123456';
    component.submitCode();
    tick();
    expect(component.twoFactorMode).toBeFalse();
    expect(component.msg).toBe('Too many incorrect codes. Please sign in again.');
  }));

  it('returns to sign-in when wrong codes lock the account', fakeAsync(() => {
    startCodeStep();
    auth.verifyTwoFactor.and.returnValue(apiError(429, { code: 'TOO_MANY_REQUESTS' }));

    component.code = '000000';
    component.submitCode();
    tick();

    expect(component.twoFactorMode).toBeFalse();
  }));

  it('allows a new code only after the cooldown, then restarts it', fakeAsync(() => {
    startCodeStep();
    fixture.detectChanges();
    const resend = () => fixture.nativeElement.querySelector('[data-testid="resend-code"]') as HTMLButtonElement;
    expect(resend().disabled).toBeTrue();
    expect(resend().textContent).toContain('Send a new code (60 s)');

    component.resendCode();
    expect(auth.resendTwoFactorCode).not.toHaveBeenCalled();

    tick(60_000);
    fixture.detectChanges();
    expect(resend().disabled).toBeFalse();

    auth.resendTwoFactorCode.and.returnValue(of({
      maskedEmail: 's***@example.com', codeExpiresInSeconds: 600, resendAvailableInSeconds: 60
    }));
    resend().click();
    fixture.detectChanges();

    expect(auth.resendTwoFactorCode).toHaveBeenCalledWith('challenge-1');
    expect(component.resendSeconds).toBe(60);
    expect(component.msg).toBe('A new code has been sent. Only the latest code works.');
    tick();
    discardPeriodicTasks();
  }));

  it('shows a clear message when the code e-mail cannot be sent', () => {
    auth.login.and.returnValue(apiError(503, { code: 'SERVICE_UNAVAILABLE' }));

    component.submit();

    expect(component.twoFactorMode).toBeFalse();
    expect(component.msg).toBe('The verification code could not be sent. Please try again later.');
  });

  it('can go back to the password form', fakeAsync(() => {
    startCodeStep();

    component.backFromTwoFactor();
    flush();
    fixture.detectChanges();

    expect(component.twoFactorMode).toBeFalse();
    expect(fixture.nativeElement.querySelector('#password')).not.toBeNull();
  }));

  function startCodeStep(): void {
    auth.login.and.returnValue(of(challenge()));
    component.password = 'secret';
    component.submit();
    tick();
  }

  function apiError(status: number, error: object) {
    return throwError(() => new HttpErrorResponse({ status, error }));
  }

  function challenge(): LoginResponse {
    return {
      token: null, userId: null as unknown as number, email: '', roles: [],
      organisationId: null, organisationCode: null, organisationName: null,
      passwordResetRequired: false, resetStatus: null, resetToken: null, message: null,
      twoFactorRequired: true, challengeId: 'challenge-1', maskedEmail: 's***@example.com',
      codeExpiresInSeconds: 600, resendAvailableInSeconds: 60
    };
  }
});
