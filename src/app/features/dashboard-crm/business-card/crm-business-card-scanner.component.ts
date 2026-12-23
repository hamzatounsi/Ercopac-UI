import { AfterViewInit, Component, ElementRef, EventEmitter, NgZone, OnDestroy, Output, ViewChild } from '@angular/core';
import { CrmI18nService } from '../services/crm-i18n.service';
import { BusinessCardOcrService } from './business-card-ocr.service';
import { filledFieldCount, parseBusinessCard, ParsedBusinessCard } from './business-card-parser';

export interface BusinessCardScan {
  card: ParsedBusinessCard;
  /** Blurry, low-contrast or sparse result: the user is asked to check every field. */
  lowQuality: boolean;
}

type CameraState = 'starting' | 'live' | 'scanning' | 'done' | 'error';
type CameraError = 'permission' | 'noCamera' | 'insecure' | 'busy' | 'unavailable';

/** Below this mean OCR confidence (0–100) the result is flagged as uncertain. */
const LOW_CONFIDENCE = 60;
/** Positioning frame: ISO/IEC 7810 ID-1 card ratio, as a share of the preview width. */
const CARD_RATIO = 85.6 / 54;
const FRAME_WIDTH = 0.88;
/** Extra margin kept around the frame when cropping, so text on the border is not cut. */
const CROP_MARGIN = 0.06;

/**
 * Camera → frame the card → capture → OCR, inside the Create Lead form. Uses getUserMedia (HTTPS or
 * localhost only) with the rear camera when there is one. The stream is stopped as soon as the photo is
 * taken or the scanner closes; the photo stays in memory and is never uploaded or stored.
 */
@Component({
  selector: 'app-crm-business-card-scanner',
  templateUrl: './crm-business-card-scanner.component.html',
  styleUrls: ['./crm-business-card-scanner.component.scss']
})
export class CrmBusinessCardScannerComponent implements AfterViewInit, OnDestroy {
  @Output() scanned = new EventEmitter<BusinessCardScan>();
  @ViewChild('video') video?: ElementRef<HTMLVideoElement>;
  @ViewChild('frame') frame?: ElementRef<HTMLElement>;

  state: CameraState = 'starting';
  cameraError: CameraError | null = null;
  photoUrl: string | null = null;
  progress = 0;
  error = '';
  notice = '';
  warning = '';
  readonly frameWidth = FRAME_WIDTH * 100;
  readonly frameRatio = CARD_RATIO;

  private stream: MediaStream | null = null;
  private destroyed = false;

  constructor(private ocr: BusinessCardOcrService, public i18n: CrmI18nService, private zone: NgZone) {}

  ngAfterViewInit(): void {
    void this.startCamera();
  }

  async startCamera(): Promise<void> {
    this.stopCamera();
    this.clearPhoto();
    this.state = 'starting';
    this.cameraError = null;
    this.error = this.notice = this.warning = '';
    if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) {
      this.fail('insecure');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 } }
      });
      if (this.destroyed) { stream.getTracks().forEach(track => track.stop()); return; }
      this.stream = stream;
      this.state = 'live';
      // the <video> exists once the state is 'live'
      setTimeout(() => this.attachStream());
      this.ocr.warmUp();
    } catch (e) {
      const name = (e as { name?: string })?.name || '';
      this.fail(name === 'NotAllowedError' || name === 'SecurityError' ? 'permission'
        : name === 'NotFoundError' || name === 'OverconstrainedError' || name === 'DevicesNotFoundError' ? 'noCamera'
        : name === 'NotReadableError' || name === 'TrackStartError' ? 'busy' : 'unavailable');
    }
  }

  /** Takes the picture (cropped to the frame), stops the camera and runs the OCR straight away. */
  async capture(): Promise<void> {
    const video = this.video?.nativeElement;
    if (this.state !== 'live' || !video || !video.videoWidth) return;
    const photo = this.cropToFrame(video);
    this.stopCamera();
    this.state = 'scanning';
    this.progress = 0;
    photo.toBlob(blob => this.zone.run(() => { if (blob && !this.destroyed) this.photoUrl = URL.createObjectURL(blob); }), 'image/jpeg', 0.85);
    try {
      const result = await this.ocr.recognize(photo, value => this.zone.run(() => this.progress = Math.round(value * 100)));
      const card = parseBusinessCard(result.text);
      const filled = filledFieldCount(card);
      if (filled === 0) {
        this.error = this.i18n.t('leads.scan.error.unreadable');
      } else {
        const lowQuality = result.confidence < LOW_CONFIDENCE || filled < 3;
        this.notice = this.i18n.t('leads.scan.done', { count: filled });
        if (lowQuality) this.warning = this.i18n.t('leads.scan.lowQuality');
        this.scanned.emit({ card, lowQuality });
      }
    } catch {
      this.error = this.i18n.t('leads.scan.error.failed');
    } finally {
      this.state = 'done';
    }
  }

  retake(): void {
    void this.startCamera();
  }

  ngOnDestroy(): void {
    this.destroyed = true;
    this.stopCamera();
    this.clearPhoto();
  }

  private attachStream(): void {
    const video = this.video?.nativeElement;
    if (!video || !this.stream) return;
    video.srcObject = this.stream;
    video.play().catch(() => { /* autoplay is allowed for muted inline video; ignore aborted plays */ });
  }

  private fail(reason: CameraError): void {
    this.stopCamera();
    this.cameraError = reason;
    this.state = 'error';
  }

  private stopCamera(): void {
    this.stream?.getTracks().forEach(track => track.stop());
    this.stream = null;
    if (this.video?.nativeElement) this.video.nativeElement.srcObject = null;
  }

  private clearPhoto(): void {
    if (this.photoUrl) URL.revokeObjectURL(this.photoUrl);
    this.photoUrl = null;
  }

  /** Maps the on-screen frame (video shown with object-fit: cover) to video pixels and crops it. */
  private cropToFrame(video: HTMLVideoElement): HTMLCanvasElement {
    const view = video.getBoundingClientRect();
    const box = this.frame?.nativeElement.getBoundingClientRect();
    const scale = Math.max(view.width / video.videoWidth, view.height / video.videoHeight);
    const offsetX = (video.videoWidth * scale - view.width) / 2;
    const offsetY = (video.videoHeight * scale - view.height) / 2;
    let sx = 0, sy = 0, sw = video.videoWidth, sh = video.videoHeight;
    if (box && box.width > 0 && scale > 0) {
      const marginX = box.width * CROP_MARGIN, marginY = box.height * CROP_MARGIN;
      sx = Math.max(0, (box.left - view.left - marginX + offsetX) / scale);
      sy = Math.max(0, (box.top - view.top - marginY + offsetY) / scale);
      sw = Math.min(video.videoWidth - sx, (box.width + 2 * marginX) / scale);
      sh = Math.min(video.videoHeight - sy, (box.height + 2 * marginY) / scale);
    }
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(sw));
    canvas.height = Math.max(1, Math.round(sh));
    canvas.getContext('2d')!.drawImage(video, sx, sy, sw, sh, 0, 0, canvas.width, canvas.height);
    return canvas;
  }
}
