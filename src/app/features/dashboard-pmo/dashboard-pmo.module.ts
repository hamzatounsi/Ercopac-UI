import { NgModule } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { TranslateModule } from '@ngx-translate/core';

import { DashboardPmoRoutingModule } from './dashboard-pmo-routing.module';
import { PmoLayoutComponent } from './pmo-layout/pmo-layout.component';
import { PmoHeaderComponent } from './widgets/pmo-header/pmo-header.component';
import { PmoSidebarComponent } from './pmo-sidebar/pmo-sidebar.component';
import { PortfolioHealthComponent } from './pages/portfolio-health/portfolio-health.component';
import { MyProcessComponent } from './pages/my-process/my-process.component';
import { MyTemplatesComponent } from './pages/my-templates/my-templates.component';
import { LessonsLearnedComponent } from './pages/lessons-learned/lessons-learned.component';

@NgModule({
  declarations: [
    PmoLayoutComponent,
    PortfolioHealthComponent,
    MyProcessComponent,
    MyTemplatesComponent,
    LessonsLearnedComponent
  ],
  imports: [
    CommonModule,
    FormsModule,
    TranslateModule,
    DashboardPmoRoutingModule,
    PmoHeaderComponent,      // standalone
    PmoSidebarComponent      // standalone
  ]
})
export class DashboardPmoModule {}