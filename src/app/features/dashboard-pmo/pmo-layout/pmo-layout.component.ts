import { Component } from '@angular/core';
import { Router } from '@angular/router';

@Component({
  selector: 'app-pmo-layout',
  templateUrl: './pmo-layout.component.html',
  styleUrls: ['./pmo-layout.component.scss']
})
export class PmoLayoutComponent {
  constructor(private router: Router) {}

  reload(): void {
    const url = this.router.url;
    this.router.navigateByUrl('/', { skipLocationChange: true })
      .then(() => this.router.navigate([url]));
  }
}