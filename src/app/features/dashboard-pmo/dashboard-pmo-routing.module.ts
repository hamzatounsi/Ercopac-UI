import { NgModule } from '@angular/core';
import { RouterModule, Routes } from '@angular/router';

import { PmoLayoutComponent } from './pmo-layout/pmo-layout.component';
import { PortfolioHealthComponent } from './pages/portfolio-health/portfolio-health.component';
import { MyProcessComponent } from './pages/my-process/my-process.component';
import { MyTemplatesComponent } from './pages/my-templates/my-templates.component';
import { LessonsLearnedComponent } from './pages/lessons-learned/lessons-learned.component';

const routes: Routes = [
  {
    path: '',
    component: PmoLayoutComponent,          // ✅ Layout parent
    children: [
      { path: '', redirectTo: 'portfolio-health', pathMatch: 'full' },
      { path: 'portfolio-health', component: PortfolioHealthComponent },
      { path: 'my-process', component: MyProcessComponent },
      { path: 'my-templates', component: MyTemplatesComponent },
      { path: 'lessons-learned', component: LessonsLearnedComponent }
    ]
  }
];

@NgModule({
  imports: [RouterModule.forChild(routes)],
  exports: [RouterModule]
})
export class DashboardPmoRoutingModule {}