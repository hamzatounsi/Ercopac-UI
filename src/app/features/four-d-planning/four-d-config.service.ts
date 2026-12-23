import { Injectable } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable, catchError, map, of, shareReplay } from 'rxjs';
import { API_BASE_URL } from 'src/app/core/config/api.config';
import { FourDConfig } from './four-d-planning.models';

const DISABLED: FourDConfig = { enabled: false, maxUploadBytes: 0, acceptedExtensions: [] };

/**
 * 4D Planning feature switch, read from the backend (PROJECTUM_4D_PLANNING_ENABLED) so the UI and
 * the API can never disagree. Kept free of three.js imports: the Gantt page uses it to show its
 * "3D Planning" button without loading the 4D bundle.
 */
@Injectable({ providedIn: 'root' })
export class FourDConfigService {
  private config$?: Observable<FourDConfig>;

  constructor(private http: HttpClient) {}

  config(): Observable<FourDConfig> {
    if (!this.config$) {
      this.config$ = this.http.get<FourDConfig>(`${API_BASE_URL}/four-d/config`).pipe(
        // A failed call hides the feature this time but is retried on the next read.
        catchError(() => {
          this.config$ = undefined;
          return of(DISABLED);
        }),
        shareReplay({ bufferSize: 1, refCount: false })
      );
    }
    return this.config$;
  }

  get enabled$(): Observable<boolean> {
    return this.config().pipe(map(c => c.enabled));
  }
}
