import { Injectable } from '@angular/core';
import { Observable } from 'rxjs';
import { CadImportProgress, CadModelData, CadWorkerRequest, CadWorkerResponse } from './cad-model';

export type CadImportEvent =
  | { type: 'progress'; progress: CadImportProgress }
  | { type: 'done'; model: CadModelData };

/**
 * Parses CAD files without blocking the UI: STEP files in a dedicated Web Worker (terminated after
 * each import so OCCT's WebAssembly heap is released), GLB files with three.js' GLTFLoader.
 */
@Injectable({ providedIn: 'root' })
export class CadImportService {

  import(buffer: ArrayBuffer, fileName: string): Observable<CadImportEvent> {
    const ext = (fileName.split('.').pop() || '').toLowerCase();
    if (ext === 'glb') {
      return new Observable<CadImportEvent>(sub => {
        sub.next({ type: 'progress', progress: { stage: 'parse' } });
        import('./gltf-to-cad')
          .then(m => m.importGlb(buffer))
          .then(model => { sub.next({ type: 'done', model }); sub.complete(); })
          .catch(e => sub.error(e));
      });
    }
    return new Observable<CadImportEvent>(sub => {
      if (typeof Worker === 'undefined') {
        sub.error(new Error('This browser cannot run the CAD importer (Web Workers are unavailable).'));
        return undefined;
      }
      const worker = new Worker(new URL('./cad-import.worker', import.meta.url), { type: 'module' });
      worker.onmessage = ({ data }: MessageEvent<CadWorkerResponse>) => {
        if (data.type === 'progress') sub.next({ type: 'progress', progress: data.progress });
        else if (data.type === 'result') { sub.next({ type: 'done', model: data.model }); sub.complete(); }
        else sub.error(new Error(data.message));
      };
      worker.onerror = e => sub.error(new Error(e.message || 'The CAD importer stopped unexpectedly.'));
      const occtBaseUrl = new URL('assets/occt/', document.baseURI).href;
      const request: CadWorkerRequest = { type: 'import', buffer, fileName, occtBaseUrl };
      worker.postMessage(request, [buffer]);
      return () => worker.terminate();
    });
  }
}
