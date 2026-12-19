import { inject } from '@angular/core';
import { CanMatchFn, Router } from '@angular/router';
import { map } from 'rxjs';
import { FourDConfigService } from './four-d-config.service';

/** The 4D route (and its bundle) only exists when the backend switch is on. */
export const fourDFeatureGuard: CanMatchFn = (_route, segments) => {
  const router = inject(Router);
  return inject(FourDConfigService).enabled$.pipe(
    map(enabled => {
      if (enabled) return true;
      const projectId = segments.find(s => /^\d+$/.test(s.path))?.path;
      return projectId ? router.createUrlTree(['/gm/projects', projectId, 'schedule']) : router.createUrlTree(['/gm']);
    })
  );
};
