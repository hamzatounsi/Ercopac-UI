import { NgModule } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { TranslateModule } from '@ngx-translate/core';

import { DashboardPmoRoutingModule } from './dashboard-pmo-routing.module';
import { PmoSidebarComponent } from './pmo-sidebar/pmo-sidebar.component';
import { PortfolioHealthComponent } from './pages/portfolio-health/portfolio-health.component';
import { MyProcessComponent } from './pages/my-process/my-process.component';
import { MyTemplatesComponent } from './pages/my-templates/my-templates.component';
import { LessonsLearnedComponent } from './pages/lessons-learned/lessons-learned.component';

import { GmDashboardService } from '../dashboard-gm/services/gm-dashboard.service';
import { GmRiskService } from '../dashboard-gm/services/gm-risk.service';

@NgModule({
  declarations: [
    PmoSidebarComponent,
    PortfolioHealthComponent,
    MyProcessComponent,
    MyTemplatesComponent,
    LessonsLearnedComponent
  ],
  imports: [
    CommonModule,
    FormsModule,
    TranslateModule,
    DashboardPmoRoutingModule
  ],
  providers: [
    GmDashboardService,
    GmRiskService
  ]
})
export class DashboardPmoModule {}