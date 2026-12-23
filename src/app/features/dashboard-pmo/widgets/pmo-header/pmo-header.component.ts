import { Component, Input } from '@angular/core';
import { CommonModule } from '@angular/common';
import { RouterModule } from '@angular/router';
import { TranslateModule } from '@ngx-translate/core';
import { AppNavButtonsComponent } from 'src/app/core/navigation/app-nav-buttons.component';
import { ProfileMenuComponent } from 'src/app/core/navigation/profile-menu.component';

@Component({
  selector: 'app-pmo-header',
  standalone: true,
  imports: [
    CommonModule,
    RouterModule,
    TranslateModule,
    AppNavButtonsComponent,
    ProfileMenuComponent
    // ✅ ProjectumNotificationsComponent RETIRÉ
  ],
  templateUrl: './pmo-header.component.html',
  styleUrls: ['./pmo-header.component.scss']
})
export class PmoHeaderComponent {
  @Input() title = 'PMO';
  @Input() subtitle = '';
}