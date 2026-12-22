import { Injectable } from '@angular/core';
import type { Worker as OcrWorker } from 'tesseract.js';

export interface OcrResult {
  text: string;
  /** Mean word confidence reported by Tesseract, 0–100. */
  confidence: number;
}

/** English, French, German and Italian models (tessdata "best_int"), served from /assets/tesseract/lang. */
const LANGUAGES = ['eng', 'fra', 'deu', 'ita'];
const ASSET_ROOT = 'assets/tesseract';
/** Long side of the image handed to the OCR: enough for card text, small enough to stay fast on phones. */
const TARGET_LONG_SIDE = 2000;

/**
 * Business card OCR on photos taken with the device camera, entirely in the browser. tesseract.js is
 * imported on first use only (its own chunk), runs in a Web Worker, and loads its engine and language
 * data from this application's assets: the photo never leaves the device and no CDN is contacted.
 */
@Injectable({ providedIn: 'root' })
export class BusinessCardOcrService {
  private worker: Promise<OcrWorker> | null = null;
  private progressListener: ((progress: number) => void) | null = null;

  /** Starts loading the engine and language data while the user frames the card. */
  warmUp(): void {
    this.getWorker().catch(() => { /* reported by recognize() */ });
  }

  async recognize(photo: HTMLCanvasElement, onProgress?: (progress: number) => void): Promise<OcrResult> {
    const image = this.prepare(photo);
    this.progressListener = onProgress || null;
    try {
      const worker = await this.getWorker();
      const result = await worker.recognize(image);
      return { text: result.data.text || '', confidence: result.data.confidence ?? 0 };
    } finally {
      this.progressListener = null;
    }
  }

  /** Frees the worker and its WASM memory (called when the lead form closes). */
  async release(): Promise<void> {
    const pending = this.worker;
    this.worker = null;
    if (!pending) return;
    try { await (await pending).terminate(); } catch { /* already gone */ }
  }

  private getWorker(): Promise<OcrWorker> {
    if (!this.worker) {
      const base = new URL(ASSET_ROOT + '/', document.baseURI).href;
      this.worker = import('tesseract.js').then(({ createWorker, OEM }) => createWorker(LANGUAGES, OEM.LSTM_ONLY, {
        workerPath: base + 'worker.min.js',
        corePath: base + 'core',
        langPath: base + 'lang',
        workerBlobURL: false,
        logger: message => {
          if (message.status === 'recognizing text') this.progressListener?.(message.progress);
        }
      }));
      this.worker.catch(() => { this.worker = null; });
    }
    return this.worker;
  }

  /** Scales the captured frame to a size Tesseract reads well and converts it to greyscale. */
  private prepare(photo: HTMLCanvasElement): HTMLCanvasElement {
    const longSide = Math.max(photo.width, photo.height);
    const scale = Math.min(TARGET_LONG_SIDE / longSide, 3);
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(photo.width * scale));
    canvas.height = Math.max(1, Math.round(photo.height * scale));
    const context = canvas.getContext('2d', { willReadFrequently: true })!;
    context.imageSmoothingQuality = 'high';
    context.drawImage(photo, 0, 0, canvas.width, canvas.height);
    const pixels = context.getImageData(0, 0, canvas.width, canvas.height);
    const data = pixels.data;
    for (let i = 0; i < data.length; i += 4) {
      const grey = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
      data[i] = data[i + 1] = data[i + 2] = grey;
    }
    context.putImageData(pixels, 0, 0);
    return canvas;
  }
}
