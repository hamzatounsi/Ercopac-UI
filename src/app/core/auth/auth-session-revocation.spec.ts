import { HTTP_INTERCEPTORS, HttpClient } from '@angular/common/http';
import { HttpClientTestingModule, HttpTestingController } from '@angular/common/http/testing';
import { Location } from '@angular/common';
import { Component, NgModule } from '@angular/core';
import { TestBed, fakeAsync, flush, flushMicrotasks } from '@angular/core/testing';
import { NavigationCancel, NavigationEnd, Router, RouterModule } from '@angular/router';
import { RouterTestingModule } from '@angular/router/testing';
import { API_PROJECTS_URL } from '../config/api.config';
import { AuthInterceptor } from './auth.interceptor';

/** A session revoked on the server (password reset elsewhere, deactivation) answers 401 to any call. */
describe('AuthInterceptor revoked sessions', () => {
  let http: HttpTestingController;
  let client: HttpClient;
  let router: jasmine.SpyObj<Router> & { url: string };

  function setUp(url: string): void {
    router = jasmine.createSpyObj('Router', ['navigate', 'getCurrentNavigation', 'serializeUrl'], { url }) as jasmine.SpyObj<Router> & { url: string };
    router.navigate.and.resolveTo(true);
    router.getCurrentNavigation.and.returnValue(null); // idle: the page is router.url
    TestBed.configureTestingModule({
      imports: [HttpClientTestingModule],
      providers: [
        { provide: HTTP_INTERCEPTORS, useClass: AuthInterceptor, multi: true },
        { provide: Router, useValue: router }
      ]
    });
    http = TestBed.inject(HttpTestingController);
    client = TestBed.inject(HttpClient);
    localStorage.clear();
    localStorage.setItem('token', 'revoked-jwt');
  }

  afterEach(() => {
    http.verify();
    localStorage.clear();
  });

  it('clears the revoked token and sends the user to the login page once', () => {
    setUp('/workspace');
    client.get(API_PROJECTS_URL).subscribe({ error: () => undefined });
    client.get(`${API_PROJECTS_URL}/1`).subscribe({ error: () => undefined });
    http.expectOne(API_PROJECTS_URL).flush({ message: 'Authentication is no longer valid' }, { status: 401, statusText: 'Unauthorized' });
    http.expectOne(`${API_PROJECTS_URL}/1`).flush({}, { status: 401, statusText: 'Unauthorized' });

    expect(localStorage.getItem('token')).toBeNull();
    expect(router.navigate).toHaveBeenCalledTimes(1);
    expect(router.navigate).toHaveBeenCalledWith(['/login'], { queryParams: { sessionExpired: true, returnUrl: '/workspace' } });
  });

  it('never redirects away from an open password reset form', () => {
    setUp('/reset-password?token=abc');
    client.get(API_PROJECTS_URL).subscribe({ error: () => undefined });
    http.expectOne(API_PROJECTS_URL).flush({}, { status: 401, statusText: 'Unauthorized' });

    expect(localStorage.getItem('token')).toBeNull();
    expect(router.navigate).not.toHaveBeenCalled();
  });

  it('does not add a returnUrl that points back to the login page (no redirect loop)', () => {
    setUp('/login?sessionExpired=true');
    client.get(API_PROJECTS_URL).subscribe({ error: () => undefined });
    http.expectOne(API_PROJECTS_URL).flush({}, { status: 401, statusText: 'Unauthorized' });

    expect(router.navigate).toHaveBeenCalledWith(['/login'], { queryParams: { sessionExpired: true, returnUrl: undefined } });
  });

  it('keeps the session on 403, 429, 500 and network failures', () => {
    setUp('/workspace');
    for (const status of [0, 403, 429, 500]) {
      client.get(`${API_PROJECTS_URL}?s=${status}`).subscribe({ error: () => undefined });
      http.expectOne(`${API_PROJECTS_URL}?s=${status}`).flush({}, { status, statusText: 'x' });
    }
    expect(localStorage.getItem('token')).toBe('revoked-jwt');
    expect(router.navigate).not.toHaveBeenCalled();
  });
});

/*
 * The same interceptor with the real Angular Router. The first navigation is held open on an
 * unresolved lazy chunk (or guard) while the 401 answers arrive, which is the window in which
 * router.url still reads "/": deterministic, no timers.
 */
@Component({ standalone: true, template: 'login' })
class LoginStubComponent {}

@Component({ standalone: true, template: 'page' })
class PageStubComponent {}

@NgModule({ imports: [RouterModule.forChild([{ path: 'new', component: PageStubComponent }])] })
class TicketsStubModule {}

describe('AuthInterceptor revoked sessions during the initial navigation', () => {
  let http: HttpTestingController;
  let client: HttpClient;
  let router: Router;
  let releaseChunk: (module: typeof TicketsStubModule) => void;
  let releaseResetGuard: (allowed: boolean) => void;
  let events: string[];

  beforeEach(() => {
    const chunk = new Promise<typeof TicketsStubModule>(resolve => (releaseChunk = resolve));
    const resetGuard = new Promise<boolean>(resolve => (releaseResetGuard = resolve));
    TestBed.configureTestingModule({
      imports: [
        HttpClientTestingModule,
        RouterTestingModule.withRoutes([
          { path: '', component: LoginStubComponent, pathMatch: 'full' },
          { path: 'login', redirectTo: '', pathMatch: 'full' },
          { path: 'reset-password', component: LoginStubComponent, canActivate: [() => resetGuard] },
          { path: 'workspace', component: PageStubComponent },
          { path: 'tickets', loadChildren: () => chunk }
        ])
      ],
      providers: [{ provide: HTTP_INTERCEPTORS, useClass: AuthInterceptor, multi: true }]
    });
    http = TestBed.inject(HttpTestingController);
    client = TestBed.inject(HttpClient);
    router = TestBed.inject(Router);
    events = [];
    router.events.subscribe(event => {
      if (event instanceof NavigationEnd) events.push(`end ${event.urlAfterRedirects}`);
      if (event instanceof NavigationCancel) events.push(`cancel ${event.url}`);
    });
    localStorage.clear();
    localStorage.setItem('token', 'revoked-jwt');
  });

  afterEach(() => {
    http.verify();
    localStorage.clear();
  });

  /** Starts the application's first navigation on the given address, as a page load does. */
  function openFirstPage(url: string): void {
    TestBed.inject(Location).replaceState(url);
    router.initialNavigation();
    flushMicrotasks();
    expect(router.navigated).withContext('the first navigation is still running').toBeFalse();
    expect(router.getCurrentNavigation()).withContext('a navigation is in progress').not.toBeNull();
    expect(router.url).withContext('router.url does not name the page being opened yet').toBe('/');
  }

  function failAll(urls: string[]): void {
    for (const url of urls) client.get(url).subscribe({ error: () => undefined });
    for (const url of urls) http.expectOne(url).flush({ message: 'Authentication is no longer valid' }, { status: 401, statusText: 'Unauthorized' });
  }

  it('immediate 401s while a lazy route loads: one redirect, to the sign-in page, never a blank page', fakeAsync(() => {
    const navigate = spyOn(router, 'navigate').and.callThrough();
    openFirstPage('/tickets/new');

    // Several calls fail at once with the same revoked token (preferences, page data, ...)
    failAll([API_PROJECTS_URL, `${API_PROJECTS_URL}/1`, `${API_PROJECTS_URL}/2`]);
    expect(localStorage.getItem('token')).toBeNull();
    expect(navigate).toHaveBeenCalledTimes(1);
    expect(navigate).toHaveBeenCalledWith(['/login'], { queryParams: { sessionExpired: true, returnUrl: '/tickets/new' } });

    // The chunk arrives after the redirect: the superseded navigation must not win
    releaseChunk(TicketsStubModule);
    flush();

    expect(events).toEqual(['cancel /tickets/new', 'end /?sessionExpired=true&returnUrl=%2Ftickets%2Fnew']);
    expect(router.url).toBe('/?sessionExpired=true&returnUrl=%2Ftickets%2Fnew');
    expect(router.routerState.snapshot.root.firstChild?.component).toBe(LoginStubComponent);
    expect(router.getCurrentNavigation()).toBeNull();
  }));

  it('the same holds when the chunk had already arrived before the 401 (navigation finished first)', fakeAsync(() => {
    openFirstPage('/tickets/new');
    releaseChunk(TicketsStubModule);
    flush();
    expect(router.url).toBe('/tickets/new');

    failAll([API_PROJECTS_URL, `${API_PROJECTS_URL}/1`]);
    flush();

    expect(localStorage.getItem('token')).toBeNull();
    expect(events).toEqual(['end /tickets/new', 'end /?sessionExpired=true&returnUrl=%2Ftickets%2Fnew']);
    expect(router.routerState.snapshot.root.firstChild?.component).toBe(LoginStubComponent);
  }));

  it('a reset link being opened is not replaced by the sign-in page', fakeAsync(() => {
    const navigate = spyOn(router, 'navigate').and.callThrough();
    openFirstPage('/reset-password?token=abc');

    failAll([API_PROJECTS_URL]);
    expect(localStorage.getItem('token')).toBeNull();
    expect(navigate).not.toHaveBeenCalled();

    releaseResetGuard(true);
    flush();
    expect(router.url).toBe('/reset-password?token=abc');
    expect(events).toEqual(['end /reset-password?token=abc']);
  }));

  it('a 401 for a request sent with an older token leaves the newer valid session alone', fakeAsync(() => {
    const navigate = spyOn(router, 'navigate').and.callThrough();
    openFirstPage('/tickets/new');

    client.get(API_PROJECTS_URL).subscribe({ error: () => undefined });
    localStorage.setItem('token', 'new-valid-jwt'); // the user signed in again meanwhile
    http.expectOne(API_PROJECTS_URL).flush({}, { status: 401, statusText: 'Unauthorized' });

    expect(localStorage.getItem('token')).toBe('new-valid-jwt');
    expect(navigate).not.toHaveBeenCalled();
    releaseChunk(TicketsStubModule);
    flush();
    expect(router.url).toBe('/tickets/new');
  }));
});
