import { NgModule, inject } from '@angular/core';
import { CanActivateFn, Router, RouterModule, Routes } from '@angular/router';
import { AuthService } from 'src/app/core/auth/auth.service';
import { AuthGuard } from 'src/app/core/auth/auth.guard';
import { RoleGuard } from 'src/app/core/auth/role.guard';

import { TicketingLayoutComponent } from './components/ticketing-layout/ticketing-layout.component';
import { TicketDashboardPageComponent } from './pages/ticket-dashboard-page/ticket-dashboard-page.component';
import { TicketDetailsPageComponent } from './pages/ticket-details-page/ticket-details-page.component';
import { PerformanceDashboardComponent } from './pages/performance-dashboard/performance-dashboard.component';
import { PlatformSettingsComponent } from './pages/platform-settings/platform-settings.component';
import { StatusesSettingsComponent } from './pages/statuses-settings/statuses-settings.component';
import { PrioritiesSettingsComponent } from './pages/priorities-settings/priorities-settings.component';
import { CustomersSettingsComponent } from './pages/customers-settings/customers-settings.component';
import { H24AgentsSettingsComponent } from './pages/h24-agents-settings/h24-agents-settings.component';
import { L2TechniciansSettingsComponent } from './pages/l2-technicians-settings/l2-technicians-settings.component';
import { LanguageSettingsComponent } from './pages/language-settings/language-settings.component';
import { LiveChatComponent } from './pages/live-chat/live-chat.component';
import { TicketCreatePageComponent } from './pages/ticket-create-page/ticket-create-page.component';
import { ClientDashboardComponent } from './pages/client-dashboard/client-dashboard.component';
import { CategoriesSettingsComponent } from './pages/categories-settings/categories-settings.component';
import { AccountsSettingsComponent } from './pages/accounts-settings/accounts-settings.component';
import { TICKETING_LEAD_ROLES, TICKETING_ROLES, TICKETING_STAFF_ROLES } from './ticketing-roles';

const staffOnly = { canActivate: [RoleGuard], data: { roles: TICKETING_STAFF_ROLES } };
const leadsOnly = { canActivate: [RoleGuard], data: { roles: TICKETING_LEAD_ROLES } };
const clientsOnly = { canActivate: [RoleGuard], data: { roles: ['CLIENT'], excludeRoles: TICKETING_STAFF_ROLES } };

// Entering the module opens the Dashboard (leads: performance, clients: their own);
// links to /tickets from inside the module still show the ticket list
const openDashboardFirst: CanActivateFn = () => {
  const router = inject(Router);
  const auth = inject(AuthService);
  if (router.url.startsWith('/tickets')) return true;
  if (auth.hasAnyRole(TICKETING_LEAD_ROLES)) return router.createUrlTree(['/tickets/dashboard']);
  if (!auth.hasAnyRole(TICKETING_STAFF_ROLES) && auth.hasAnyRole(['CLIENT'])) return router.createUrlTree(['/tickets/my-dashboard']);
  return true;
};

const routes: Routes = [
  {
    path: '',
    component: TicketingLayoutComponent,
    canActivate: [AuthGuard, RoleGuard],
    data: { roles: TICKETING_ROLES, excludeRoles: ['ORG_ADMIN', 'PLATFORM_OWNER'] },
    children: [
      { path: '', component: TicketDashboardPageComponent, canActivate: [openDashboardFirst] },
      { path: 'dashboard', component: PerformanceDashboardComponent, ...leadsOnly },
      { path: 'chat', component: LiveChatComponent },
      { path: 'my-dashboard', component: ClientDashboardComponent, ...clientsOnly },
      { path: 'new', component: TicketCreatePageComponent },
      // Settings: everyone sets their language; the support team sees the rest, leads change it
      {
        path: 'settings',
        component: PlatformSettingsComponent,
        children: [
          { path: '', redirectTo: 'language', pathMatch: 'full' },
          { path: 'language', component: LanguageSettingsComponent },
          { path: 'h24-agents', component: H24AgentsSettingsComponent, ...staffOnly },
          { path: 'l2-technicians', component: L2TechniciansSettingsComponent, ...staffOnly },
          { path: 'accounts', component: AccountsSettingsComponent, ...leadsOnly },
          { path: 'statuses', component: StatusesSettingsComponent, ...staffOnly },
          { path: 'categories', component: CategoriesSettingsComponent, ...staffOnly },
          { path: 'priorities', component: PrioritiesSettingsComponent, ...staffOnly },
          { path: 'customers', component: CustomersSettingsComponent, ...staffOnly }
        ]
      },
      // Keep last: any other segment is a ticket id
      { path: ':id', component: TicketDetailsPageComponent }
    ]
  }
];

@NgModule({
  imports: [RouterModule.forChild(routes)],
  exports: [RouterModule]
})
export class TicketingRoutingModule {}
