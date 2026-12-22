import { AppNavButtonsComponent } from 'src/app/core/navigation/app-nav-buttons.component';
import { ProfileMenuComponent } from 'src/app/core/navigation/profile-menu.component';
import { NgModule } from '@angular/core';
import { TranslateModule } from '@ngx-translate/core';
import { CommonModule } from '@angular/common';
import { FormsModule, ReactiveFormsModule } from '@angular/forms';
import { RouterModule } from '@angular/router';
import { DashboardCrmRoutingModule } from './dashboard-crm-routing.module';
import { CrmLayoutComponent } from './layouts/crm-layout/crm-layout.component';
import { CrmDashboardPageComponent } from './pages/crm-dashboard-page/crm-dashboard-page.component';
import { CrmLeadsPageComponent } from './pages/crm-leads-page/crm-leads-page.component';
import { CrmLeadDetailPageComponent } from './pages/crm-lead-detail-page/crm-lead-detail-page.component';
import { CrmAccountsPageComponent } from './pages/crm-accounts-page/crm-accounts-page.component';
import { CrmAccountDetailPageComponent } from './pages/crm-account-detail-page/crm-account-detail-page.component';
import { CrmOpportunitiesPageComponent } from './pages/crm-opportunities-page/crm-opportunities-page.component';
import { CrmOpportunityDetailPageComponent } from './pages/crm-opportunity-detail-page/crm-opportunity-detail-page.component';
import { CrmManagerViewPageComponent } from './pages/crm-manager-view-page/crm-manager-view-page.component';
import { CrmReportsPageComponent } from './pages/crm-reports-page/crm-reports-page.component';
import { CrmAnalyticsPageComponent } from './pages/crm-analytics-page/crm-analytics-page.component';
import { CrmSettingsPageComponent } from './pages/crm-settings-page/crm-settings-page.component';
import { CrmDatePipe } from './shared/crm-date.pipe';
import { SalesDashboardComponent } from './pages/sales-dashboard/sales-dashboard.component';
import { CustomerSuccessDashboardComponent } from './pages/customer-success-dashboard/customer-success-dashboard.component';
import { CrmArchivedOpportunitiesPageComponent } from './pages/crm-archived-opportunities-page/crm-archived-opportunities-page.component';
import { CrmBusinessCardScannerComponent } from './business-card/crm-business-card-scanner.component';

@NgModule({
  declarations: [CrmLayoutComponent, CrmDashboardPageComponent, CrmLeadsPageComponent, CrmLeadDetailPageComponent,
    CrmAccountsPageComponent, CrmAccountDetailPageComponent, CrmOpportunitiesPageComponent,
    CrmOpportunityDetailPageComponent, CrmManagerViewPageComponent, CrmReportsPageComponent, CrmAnalyticsPageComponent, CrmSettingsPageComponent, CrmDatePipe, SalesDashboardComponent, CustomerSuccessDashboardComponent, CrmArchivedOpportunitiesPageComponent,
    CrmBusinessCardScannerComponent],
  imports: [CommonModule, FormsModule, ReactiveFormsModule, RouterModule, DashboardCrmRoutingModule, TranslateModule, AppNavButtonsComponent, ProfileMenuComponent]
})
export class DashboardCrmModule {}
