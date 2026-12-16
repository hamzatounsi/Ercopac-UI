import { HttpClient } from '@angular/common/http';
import { Injectable } from '@angular/core';
import { tap } from 'rxjs/operators';
import { jwtDecode } from 'jwt-decode';
import { API_AUTH_URL } from '../config/api.config';
import { accessibleWorkspaceModules, WorkspaceModule } from './role-module.config';

// 👇 MISE À JOUR : Ajout de H24 et H24_LEAD
export type AppRole =
  | 'PLATFORM_OWNER'
  | 'ORG_ADMIN'
  | 'PROJECT_MANAGER'
  | 'PROJECT_MANAGER_LEAD'
  | 'MANAGER'
  | 'DEPARTMENT_MANAGER'
  | 'EMPLOYEE'
  | 'SALES_MANAGER_LEAD'
  | 'SALES_MANAGER'
  | 'SYSTEM_ENGINEER'
  | 'CLIENT'
  | 'H24'
  | 'H24_LEAD'
  | 'PMO'; 

interface JwtPayload {
  sub?: string;
  userId?: number;
  role?: string;
  roles?: string[];
  organisationId?: number;
  organisationName?: string;
  orgName?: string;
  organizationName?: string;
  organisation?: string;
  exp?: number;
  fullName?: string;
  name?: string;
  username?: string;
  /** INTERNAL (staff) or CUSTOMER (customer user: Ticketing only). Tokens issued before it are INTERNAL. */
  userType?: 'INTERNAL' | 'CUSTOMER';
}

export interface LoginResponse {
  token: string | null;
  userId: number;
  email: string;
  roles: AppRole[];
  organisationId: number | null;
  organisationCode: string | null;
  organisationName: string | null;
  passwordResetRequired: boolean;
  resetStatus: string | null;
  resetToken: string | null;
  message: string | null;
  /** Untrusted browser: no token yet, the user must enter the e-mailed code for challengeId. */
  twoFactorRequired?: boolean;
  challengeId?: string | null;
  maskedEmail?: string | null;
  codeExpiresInSeconds?: number | null;
  resendAvailableInSeconds?: number | null;
}

export interface TwoFactorChallengeResponse {
  maskedEmail: string;
  codeExpiresInSeconds: number;
  resendAvailableInSeconds: number;
}

@Injectable({ providedIn: 'root' })
export class AuthService {
  private loginUrl = `${API_AUTH_URL}/login`;

  constructor(private http: HttpClient) {}

  /**
   * withCredentials sends the HttpOnly projectum_device cookie (needed in dev, where the API is on
   * another port); a trusted browser then gets its token without a code.
   */
  login(username: string, password: string) {
    return this.http.post<LoginResponse>(this.loginUrl, { username, password }, { withCredentials: true })
      .pipe(tap(res => this.storeToken(res)));
  }

  /** On success the backend also sets the projectum_device cookie, so this browser is trusted. */
  verifyTwoFactor(challengeId: string, code: string) {
    return this.http.post<LoginResponse>(`${API_AUTH_URL}/2fa/verify`, { challengeId, code }, { withCredentials: true })
      .pipe(tap(res => this.storeToken(res)));
  }

  resendTwoFactorCode(challengeId: string) {
    return this.http.post<TwoFactorChallengeResponse>(`${API_AUTH_URL}/2fa/resend`, { challengeId });
  }

  private storeToken(res: LoginResponse): void {
    if (res.token) {
      localStorage.setItem('token', res.token);
    } else {
      this.logout();
    }
  }

  logout(): void {
    localStorage.removeItem('token');
    localStorage.removeItem('roles');
  }

  getToken(): string | null {
    return localStorage.getItem('token');
  }

  isLoggedIn(): boolean {
    return this.isTokenValid();
  }

  isTokenValid(): boolean {
    const token = this.getToken();
    if (!token) return false;

    try {
      const decoded = jwtDecode<JwtPayload>(token);
      return typeof decoded.exp === 'number' && decoded.exp * 1000 > Date.now();
    } catch {
      return false;
    }
  }

  getRoles(): AppRole[] {
    const payload = this.getPayload();
    if (!payload) return [];

    const roles = payload.roles || (payload.role ? [payload.role] : []);
    return roles
      .map(role => role.replace(/^ROLE_/, '') as AppRole)
      .filter((role, index, values) => values.indexOf(role) === index);
  }

  getOrganisationName(): string {
    const token = localStorage.getItem('token');
    if (!token) return '';
    try {
      const payload = jwtDecode<JwtPayload>(token);
      return payload.organisationName || payload.orgName || payload.organizationName || payload.organisation || '';
    } catch {
      return '';
    }
  }

  getCurrentUsername(): string {
    const token = this.getToken();
    if (!token) return '';
    try {
      const payload = jwtDecode<JwtPayload>(token);
      return payload.fullName || payload.name || payload.username || payload.sub || '';
    } catch {
      return '';
    }
  }

  /** The JWT subject is the login e-mail; empty when the subject is not an e-mail. */
  getCurrentEmail(): string {
    const subject = this.getPayload()?.sub || '';
    return subject.includes('@') ? subject : '';
  }

  getCurrentRole(): AppRole | '' {
    return this.getRoles()[0] || '';
  }

  hasRole(role: AppRole | string): boolean {
    return this.getRoles().includes(role.replace(/^ROLE_/, '') as AppRole);
  }

  hasAnyRole(roles: readonly (AppRole | string)[]): boolean {
    return roles.some(role => this.hasRole(role));
  }

  getAccessibleWorkspaceModules(): WorkspaceModule[] {
    return accessibleWorkspaceModules(this.getRoles(), this.isCustomerUser());
  }

  /** Customer user of the organisation: signs in to the Ticketing app only (enforced by the backend too). */
  isCustomerUser(): boolean {
    return this.getPayload()?.userType === 'CUSTOMER';
  }

  getCurrentUserId(): number | null {
    return this.getPayload()?.userId ?? null;
  }

  getOrganisationId(): number | null {
    return this.getPayload()?.organisationId ?? null;
  }

  getHomeRoute(): string {
    if (!this.isLoggedIn()) {
      console.log('❌ Not logged in');
      return '/login';
    }
    
    if (this.isCustomerUser()) return '/tickets';
    const roles = this.getRoles();
    if (roles.includes('PLATFORM_OWNER')) return '/owner';
    if (roles.length === 1 && roles[0] === 'ORG_ADMIN') return '/org-admin';
    return '/workspace';
  }

  resetPassword(token: string, newPassword: string) {
    return this.http.post<any>(`${API_AUTH_URL}/password-reset/reset`, { token, newPassword })
      .pipe(tap(() => this.logout()));
  }

  requestPasswordReset(email: string) {
    return this.http.post<any>(`${API_AUTH_URL}/password-reset/request`, { email });
  }

  checkApprovedReset(email: string) {
    return this.http.post<any>(`${API_AUTH_URL}/password-reset/check-approved`, { email });
  }

  private getPayload(): JwtPayload | null {
    const token = this.getToken();
    if (!token) return null;
    try {
      return jwtDecode<JwtPayload>(token);
    } catch {
      return null;
    }
  }
}
