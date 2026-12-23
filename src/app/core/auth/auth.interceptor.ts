import { Injectable } from '@angular/core';
import {
  HttpEvent,
  HttpHandler,
  HttpInterceptor,
  HttpRequest
} from '@angular/common/http';

import { catchError, Observable, throwError } from 'rxjs';
import { AuthService } from './auth.service';
import { Router } from '@angular/router';

@Injectable()
export class AuthInterceptor implements HttpInterceptor {

  constructor(private auth: AuthService, private router: Router) {}

  intercept(
    req: HttpRequest<any>,
    next: HttpHandler
  ): Observable<HttpEvent<any>> {

    // NEVER attach token to auth endpoints
    if (
      req.url.includes('/api/auth/login') ||
      req.url.includes('/api/auth/2fa/') ||
      req.url.includes('/api/auth/register') ||
      req.url.includes('/api/auth/refresh') ||
      req.url.includes('/api/auth/password-reset/request') ||
      req.url.includes('/api/auth/password-reset/reset') ||
      req.url.includes('/api/auth/password-reset/check-approved')
    ) {
      return next.handle(req);
    }

    const token = this.auth.getToken();

    // No token -> continue normally
    if (!token) {
      return next.handle(req);
    }

    // Attach JWT
    const cloned = req.clone({
      setHeaders: {
        Authorization: `Bearer ${token}`
      }
    });

    return next.handle(cloned).pipe(
      catchError(error => {
        // Only the first 401 for this token acts: logout() runs synchronously, so every other request
        // that fails with the same revoked token sees a different stored token and adds no redirect.
        if (error?.status === 401 && this.auth.getToken() === token) {
          const currentUrl = this.pageUrl();
          this.auth.logout();
          // A reset link is public and must survive an unrelated request made with an old JWT.
          const onResetPage = currentUrl.startsWith('/reset-password')
            || (typeof window !== 'undefined' && window.location.pathname === '/reset-password');
          if (!onResetPage) {
            const returnUrl = currentUrl.startsWith('/login') ? undefined : currentUrl;
            void this.router.navigate(['/login'], {
              queryParams: { sessionExpired: true, returnUrl }
            });
          }
        }
        return throwError(() => error);
      })
    );
  }

  /**
   * The page the user is opening. While a navigation is still running (the first load of a lazy
   * route waits for its chunk, and a 401 can arrive meanwhile), router.url still names the previous
   * page, which is "/" before the first navigation has ended. The Router's current navigation names
   * the real destination, and the redirect below supersedes it (Angular cancels the older navigation).
   */
  private pageUrl(): string {
    const pending = this.router.getCurrentNavigation();
    return pending ? this.router.serializeUrl(pending.finalUrl ?? pending.extractedUrl) : this.router.url;
  }
}
