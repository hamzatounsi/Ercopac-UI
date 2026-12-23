import type { AppRole } from './auth.service';
import { APPLICATION_ICONS } from '../config/application-icons';

export type WorkspaceModuleKey =
  | 'PLATFORM_ADMIN' | 'ORGANISATION_ADMIN' | 'PROJECTUM' | 'TRACKER' | 'COMMAND_CENTER'
  | 'DEPARTMENT' | 'EMPLOYEE' | 'CRM' | 'TICKETING' | 'PMO';  // ← PMO

export interface WorkspaceModule {
  key: WorkspaceModuleKey;
  name: string;
  route: string;
  icon: string;
}

const WORKSPACE_MODULES: Record<WorkspaceModuleKey, WorkspaceModule> = {
  PLATFORM_ADMIN:     { key: 'PLATFORM_ADMIN',     name: 'Platform',          route: '/owner',                 icon: 'admin_panel_settings' },
  ORGANISATION_ADMIN: { key: 'ORGANISATION_ADMIN', name: 'Organisation Admin',route: '/org-admin',             icon: 'shield_person' },
  PROJECTUM:          { key: 'PROJECTUM',          name: 'Projectum',         route: '/gm/projectum',          icon: APPLICATION_ICONS.projectum },
  TRACKER: { key: 'TRACKER', name: 'Tracker', route: '/gm/tracker', icon: 'fact_check' },
  COMMAND_CENTER:     { key: 'COMMAND_CENTER',     name: 'Command Center',    route: '/gm/company-dashboard',  icon: APPLICATION_ICONS.companyDashboard },
  DEPARTMENT:         { key: 'DEPARTMENT',         name: 'My Department',     route: '/department',            icon: APPLICATION_ICONS.myDepartment },
  EMPLOYEE:           { key: 'EMPLOYEE',           name: 'Employee',          route: '/employee',              icon: APPLICATION_ICONS.employee },
  CRM:                { key: 'CRM',                name: 'My CRM',            route: '/crm/opportunities',     icon: APPLICATION_ICONS.myCrm },
  TICKETING:          { key: 'TICKETING',          name: 'My Ticketing',      route: '/tickets',               icon: APPLICATION_ICONS.ticketing },
  PMO:                { key: 'PMO',                name: 'My PMO',            route: '/pmo',                   icon: APPLICATION_ICONS.pmo }   // ← AJOUT
};

export const ROLE_MODULE_MAP: Record<AppRole, WorkspaceModuleKey> = {
  PLATFORM_OWNER: 'PLATFORM_ADMIN', ORG_ADMIN: 'ORGANISATION_ADMIN',
  PROJECT_MANAGER: 'PROJECTUM', PROJECT_MANAGER_LEAD: 'PROJECTUM',
  MANAGER: 'COMMAND_CENTER', DEPARTMENT_MANAGER: 'DEPARTMENT', EMPLOYEE: 'EMPLOYEE',
  SALES_MANAGER_LEAD: 'CRM', SALES_MANAGER: 'CRM', SYSTEM_ENGINEER: 'CRM',
  CLIENT: 'TICKETING', H24: 'TICKETING', H24_LEAD: 'TICKETING',
  PMO: 'PMO'   // ← AJOUT (obligatoire : le Record est exhaustif)
};

export function accessibleWorkspaceModules(
  roles: readonly AppRole[],
  isCustomerUser = false
): WorkspaceModule[] {
  const keys = roles.map(r => ROLE_MODULE_MAP[r]).filter(Boolean);

  const hasTicketingAccess = roles.some(r =>
    ['CLIENT','SALES_MANAGER','SALES_MANAGER_LEAD','PLATFORM_OWNER','ORG_ADMIN','H24','H24_LEAD'].includes(r));
  if (hasTicketingAccess && !keys.includes('TICKETING')) keys.push('TICKETING');
const hasTrackerAccess = roles.some(r => ['PROJECT_MANAGER', 'PROJECT_MANAGER_LEAD'].includes(r));
if (hasTrackerAccess && !keys.includes('TRACKER')) keys.push('TRACKER');
  // Un compte CLIENT ne voit que le Ticketing
  if (isCustomerUser) return [WORKSPACE_MODULES.TICKETING];

  return [...new Set(keys)].map(k => WORKSPACE_MODULES[k]);
}

export function directRouteForRole(role: AppRole): string {
  return WORKSPACE_MODULES[ROLE_MODULE_MAP[role]].route;
}