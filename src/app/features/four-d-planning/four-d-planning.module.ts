import { NgModule } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { RouterModule, Routes } from '@angular/router';
import { TranslateModule } from '@ngx-translate/core';

import { FourDPlanningPageComponent } from './pages/four-d-planning-page/four-d-planning-page.component';

const routes: Routes = [{ path: '', component: FourDPlanningPageComponent }];

/**
 * 4D Planning workspace. Lazy-loaded from the GM routes (projects/:id/4d-planning) so three.js and
 * the CAD importer are only downloaded when the feature is enabled and opened.
 */
@NgModule({
  declarations: [FourDPlanningPageComponent],
  imports: [CommonModule, FormsModule, TranslateModule, RouterModule.forChild(routes)]
})
export class FourDPlanningModule {}
