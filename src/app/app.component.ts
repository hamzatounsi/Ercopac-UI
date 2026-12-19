import { Component } from '@angular/core';
import { Title } from '@angular/platform-browser';
import { NavigationEnd, NavigationError, Router } from '@angular/router';
import { filter } from 'rxjs/operators';
import { PreferencesService } from './core/services/preferences.service';
import { isChunkLoadError, reloadOnceForNewVersion } from './core/chunk-reload';

@Component({
  selector: 'app-root',
  templateUrl: './app.component.html',
  styleUrls: ['./app.component.scss']
})
export class AppComponent {
  constructor(router: Router, title: Title, readonly preferences: PreferencesService) {
    // the saved profile (language, theme) wins over the locally cached choice
    preferences.loadFromServer();
    router.events.pipe(filter(event => event instanceof NavigationEnd)).subscribe(event => {
      const url = (event as NavigationEnd).urlAfterRedirects;
      title.setTitle(this.titleFor(url));
    });
    // A tab left open across a deployment asks for removed lazy chunks: reload it once on the new version
    router.events.pipe(filter(event => event instanceof NavigationError)).subscribe(event => {
      const failed = event as NavigationError;
      if (isChunkLoadError(failed.error)) {
        reloadOnceForNewVersion(failed.url);
      }
    });
  }

  private titleFor(url: string): string {
    if (url === '/') return 'Projectum | Project & Resource Management';
    if (url.startsWith('/login')) return 'Login | Projectum';
    if (url.startsWith('/workspace')) return 'Workspace | Projectum';
    if (url.includes('/command-center')) return 'Command Center | Projectum';
    if (url.includes('/milestones')) return 'Milestones | Projectum';
    return 'Projectum | Project & Resource Management';
  }
}
