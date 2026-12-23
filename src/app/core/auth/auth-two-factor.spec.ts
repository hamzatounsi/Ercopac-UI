import { HTTP_INTERCEPTORS, HttpClient } from '@angular/common/http';
import { HttpClientTestingModule, HttpTestingController } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { API_AUTH_URL, API_PROJECTS_URL } from '../config/api.config';
import { AuthInterceptor } from './auth.interceptor';
import { AuthService, LoginResponse } from './auth.service';

describe('AuthService e-mail code sign-in', () => {
  let service: AuthService;
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [HttpClientTestingModule],
      providers: [
        { provide: HTTP_INTERCEPTORS, useClass: AuthInterceptor, multi: true },
        { provide: Router, useValue: jasmine.createSpyObj('Router', ['navigate'], { url: '/' }) }
      ]
    });
    service = TestBed.inject(AuthService);
    http = TestBed.inject(HttpTestingController);
    localStorage.clear();
  });

  afterEach(() => {
    http.verify();
    localStorage.clear();
  });

  it('sends the device cookie with the login and stores no token while a code is required', () => {
    localStorage.setItem('token', 'old-jwt');
    let response: LoginResponse | undefined;
    service.login('sara@example.com', 'secret').subscribe(res => (response = res));

    const req = http.expectOne(`${API_AUTH_URL}/login`);
    expect(req.request.withCredentials).toBeTrue();
    req.flush(challenge());

    expect(response?.twoFactorRequired).toBeTrue();
    expect(localStorage.getItem('token')).toBeNull();
  });

  it('still stores the token when a trusted browser signs in directly', () => {
    service.login('sara@example.com', 'secret').subscribe();

    http.expectOne(`${API_AUTH_URL}/login`).flush({ ...challenge(), token: 'jwt', twoFactorRequired: false, challengeId: null });

    expect(localStorage.getItem('token')).toBe('jwt');
  });

  it('verifies the code with credentials, so the trusted-device cookie is kept, and stores the token', () => {
    service.verifyTwoFactor('challenge-1', '123456').subscribe();

    const req = http.expectOne(`${API_AUTH_URL}/2fa/verify`);
    expect(req.request.method).toBe('POST');
    expect(req.request.body).toEqual({ challengeId: 'challenge-1', code: '123456' });
    expect(req.request.withCredentials).toBeTrue();
    req.flush({ ...challenge(), token: 'jwt', twoFactorRequired: false });

    expect(localStorage.getItem('token')).toBe('jwt');
  });

  it('asks for a new code for the same challenge', () => {
    service.resendTwoFactorCode('challenge-1').subscribe();

    const req = http.expectOne(`${API_AUTH_URL}/2fa/resend`);
    expect(req.request.body).toEqual({ challengeId: 'challenge-1' });
    req.flush({ maskedEmail: 's***@example.com', codeExpiresInSeconds: 600, resendAvailableInSeconds: 60 });
  });

  it('clears a stale JWT only after a successful password reset', () => {
    localStorage.setItem('token', 'old-jwt');
    service.resetPassword('fixture-token', ' New password ').subscribe();
    const req = http.expectOne(`${API_AUTH_URL}/password-reset/reset`);
    expect(req.request.headers.has('Authorization')).toBeFalse();
    expect(req.request.body).toEqual({ token: 'fixture-token', newPassword: ' New password ' });
    expect(localStorage.getItem('token')).toBe('old-jwt');
    req.flush({ message: 'Password updated successfully.' });
    expect(localStorage.getItem('token')).toBeNull();
  });

  it('never attaches a stored JWT to the e-mail code endpoints, but still does elsewhere', () => {
    localStorage.setItem('token', 'old-jwt');
    const client = TestBed.inject(HttpClient);

    service.verifyTwoFactor('challenge-1', '123456').subscribe();
    service.resendTwoFactorCode('challenge-1').subscribe();
    client.get(API_PROJECTS_URL).subscribe();

    const verify = http.expectOne(`${API_AUTH_URL}/2fa/verify`);
    const resend = http.expectOne(`${API_AUTH_URL}/2fa/resend`);
    const projects = http.expectOne(API_PROJECTS_URL);
    expect(verify.request.headers.has('Authorization')).toBeFalse();
    expect(resend.request.headers.has('Authorization')).toBeFalse();
    expect(projects.request.headers.get('Authorization')).toBe('Bearer old-jwt');
    verify.flush({ ...challenge(), token: 'jwt' });
    resend.flush({});
    projects.flush([]);
  });

  it('does not erase a newer login when an older request later returns 401', () => {
    localStorage.setItem('token', 'old-jwt');
    TestBed.inject(HttpClient).get(API_PROJECTS_URL).subscribe({ error: () => undefined });
    const request = http.expectOne(API_PROJECTS_URL);
    localStorage.setItem('token', 'new-jwt');
    request.flush({ code: 'UNAUTHORIZED' }, { status: 401, statusText: 'Unauthorized' });
    expect(localStorage.getItem('token')).toBe('new-jwt');
  });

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
