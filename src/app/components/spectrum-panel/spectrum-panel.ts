import {
  AfterViewInit,
  ChangeDetectionStrategy,
  ChangeDetectorRef,
  Component,
  ElementRef,
  EventEmitter,
  NgZone,
  OnDestroy,
  OnInit,
  Output,
  ViewChild,
} from '@angular/core';
import { DecimalPipe, UpperCasePipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { Subscription } from 'rxjs';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { MatMenuModule } from '@angular/material/menu';
import { MatTooltipModule } from '@angular/material/tooltip';
import { MatSlideToggleModule } from '@angular/material/slide-toggle';
import { MatSliderModule } from '@angular/material/slider';
import { MatDividerModule } from '@angular/material/divider';
import { RigService } from '../../services/rig.service';
import {
  SpectrumCaps,
  SpectrumFrame,
  SpectrumService,
  SpectrumSourceState,
} from '../../services/spectrum.service';

type PaletteId = 'turbo' | 'viridis' | 'classic' | 'ice' | 'hot' | 'gray';

interface SpectrumPrefs {
  palette: PaletteId;
  autoLevel: boolean;
  minLevel: number;
  maxLevel: number;
  smoothing: number; // 0 = off, 1 = light, 2 = medium, 3 = heavy
  freqBlur: boolean;
  peakHold: boolean;
  tuneStepHz: number; // 0 = free
  totalHeight: number;
  splitRatio: number; // 0.2 .. 0.8 (spectrum portion)
}

const PREFS_KEY = 'neko_spectrum_prefs_v1';
const WF_STRIP_ROWS = 128;

const DEFAULT_PREFS: SpectrumPrefs = {
  palette: 'turbo',
  autoLevel: true,
  minLevel: 20,
  maxLevel: 220,
  smoothing: 1,
  freqBlur: false,
  peakHold: false,
  tuneStepHz: 100,
  totalHeight: 360,
  splitRatio: 0.4,
};

interface WFStrip {
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
  imgData: ImageData;
  buf32: Uint32Array;
  rowsFilled: number;
}

@Component({
  selector: 'app-spectrum-panel',
  standalone: true,
  imports: [
    DecimalPipe,
    UpperCasePipe,
    FormsModule,
    MatButtonModule,
    MatIconModule,
    MatMenuModule,
    MatTooltipModule,
    MatSlideToggleModule,
    MatSliderModule,
    MatDividerModule,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './spectrum-panel.html',
  styleUrl: './spectrum-panel.scss',
})
export class SpectrumPanelComponent implements OnInit, AfterViewInit, OnDestroy {
  @ViewChild('stageEl', { static: true }) stageEl!: ElementRef<HTMLDivElement>;
  @ViewChild('specCanvas', { static: true }) specCanvasRef!: ElementRef<HTMLCanvasElement>;
  @ViewChild('axisCanvas', { static: true }) axisCanvasRef!: ElementRef<HTMLCanvasElement>;
  @ViewChild('wfViewport', { static: true }) wfViewportRef!: ElementRef<HTMLDivElement>;
  @ViewChild('wfVfoLine', { static: true }) wfVfoLineRef!: ElementRef<HTMLDivElement>;
  @ViewChild('wfHoverLine', { static: true }) wfHoverLineRef!: ElementRef<HTMLDivElement>;
  @Output() theatreChange = new EventEmitter<boolean>();

  prefs: SpectrumPrefs = this.loadPrefs();
  theatreMode = false;
  caps: SpectrumCaps | null = null;
  state: SpectrumSourceState = { scopeId: 0, mode: 'center', spanHz: 100000, refDb: 0, hold: false };
  connected = false;
  active = false;
  errorMsg = '';
  fpsDisplay = 0;

  readonly palettes: { id: PaletteId; label: string }[] = [
    { id: 'turbo', label: 'Turbo' },
    { id: 'viridis', label: 'Viridis' },
    { id: 'classic', label: 'Classic' },
    { id: 'ice', label: 'Ice' },
    { id: 'hot', label: 'Hot' },
    { id: 'gray', label: 'Grayscale' },
  ];

  readonly refOptions = [-30, -25, -20, -15, -10, -5, 0, 5, 10, 15, 20, 25, 30];
  readonly tuneSteps = [
    { hz: 0, label: 'Free' },
    { hz: 100, label: '100 Hz' },
    { hz: 500, label: '500 Hz' },
    { hz: 1000, label: '1 kHz' },
  ];

  // Runtime render state (kept outside Angular CD)
  private subs = new Subscription();
  private resizeObserver: ResizeObserver | null = null;
  private rafId: number | null = null;
  private paletteLUT = new Uint32Array(256);

  private latestFrame: SpectrumFrame | null = null;
  private smoothed: Float32Array | null = null;
  private peakHoldBuf: Float32Array | null = null;
  private lastTsMs = -1;
  private dirtySpectrum = false;

  // Auto-level state
  private autoMin = 15;
  private autoMax = 210;
  private autoInit = false;

  // Waterfall strip stack (each strip is WF_STRIP_ROWS tall, newest row at bottom of strip? No: top-down scrolling)
  private wfStrips: WFStrip[] = [];
  private wfBinsWidth = 0;

  // Axis bounds for current frame
  private lowFreqHz = 0;
  private highFreqHz = 0;
  private axisValid = false;

  // Hover & drag tuning state
  private hoverNormX: number | null = null;
  private hoverClientY = 0;
  private draggingTune = false;
  private draggingSplit = false;
  private draggingHeight = false;
  private dragStartY = 0;
  private dragStartHeight = 360;

  // FPS counter
  private frameCounter = 0;
  private fpsTimer: ReturnType<typeof setInterval> | null = null;

  constructor(
    public spectrum: SpectrumService,
    public rig: RigService,
    private zone: NgZone,
    private cdr: ChangeDetectorRef,
  ) {
    this.buildPalette(this.prefs.palette);
  }

  ngOnInit() {
    this.subs.add(
      this.spectrum.connected$.subscribe(v => {
        this.connected = v;
        this.cdr.markForCheck();
      }),
    );
    this.subs.add(
      this.spectrum.active$.subscribe(v => {
        this.active = v;
        this.cdr.markForCheck();
      }),
    );
    this.subs.add(
      this.spectrum.caps$.subscribe(c => {
        this.caps = c;
        this.cdr.markForCheck();
      }),
    );
    this.subs.add(
      this.spectrum.state$.subscribe(st => {
        this.state = st;
        this.cdr.markForCheck();
      }),
    );
    this.subs.add(
      this.spectrum.error$.subscribe(e => {
        this.errorMsg = e;
        this.cdr.markForCheck();
      }),
    );
    this.subs.add(
      this.rig.frequency$.subscribe(() => {
        this.dirtySpectrum = true;
      }),
    );
    this.subs.add(
      this.rig.mode$.subscribe(() => {
        this.dirtySpectrum = true;
      }),
    );
    this.subs.add(
      this.rig.passband$.subscribe(() => {
        this.dirtySpectrum = true;
      }),
    );

    this.zone.runOutsideAngular(() => {
      this.subs.add(
        this.spectrum.frame$.subscribe(frame => {
          this.onFrame(frame);
        }),
      );
    });

    this.fpsTimer = setInterval(() => {
      const fps = this.frameCounter;
      this.frameCounter = 0;
      if (fps !== this.fpsDisplay) {
        this.fpsDisplay = fps;
        this.cdr.markForCheck();
      }
    }, 1000);

    // Connect on mount; disconnecting on unmount auto-pauses the rig spectrum stream.
    this.spectrum.connect();
  }

  ngAfterViewInit() {
    this.zone.runOutsideAngular(() => {
      this.resizeCanvases();
      this.resizeObserver = new ResizeObserver(() => {
        this.resizeCanvases();
        this.dirtySpectrum = true;
        this.drawAxis();
      });
      this.resizeObserver.observe(this.stageEl.nativeElement);

      const tick = () => {
        if (this.dirtySpectrum) {
          this.dirtySpectrum = false;
          this.drawSpectrum();
          this.drawAxis();
          this.updateWaterfallOverlays();
        }
        this.rafId = requestAnimationFrame(tick);
      };
      this.rafId = requestAnimationFrame(tick);
    });
  }

  ngOnDestroy() {
    if (this.theatreMode) {
      this.theatreMode = false;
      this.theatreChange.emit(false);
    }
    this.subs.unsubscribe();
    if (this.fpsTimer) clearInterval(this.fpsTimer);
    if (this.rafId !== null) cancelAnimationFrame(this.rafId);
    this.resizeObserver?.disconnect();
    window.removeEventListener('pointermove', this.onWindowPointerMove);
    window.removeEventListener('pointerup', this.onWindowPointerUp);
    this.spectrum.disconnect();
  }

  // --- Computed heights ---

  get effectiveTotalHeight(): number {
    if (this.theatreMode) {
      return Math.max(360, Math.round(window.innerHeight * 0.62));
    }
    if (window.innerWidth <= 768) {
      return Math.min(this.prefs.totalHeight, 260);
    }
    return this.prefs.totalHeight;
  }

  get spectrumHeightPx(): number {
    const usable = Math.max(120, this.effectiveTotalHeight - 24);
    return Math.round(usable * this.prefs.splitRatio);
  }

  get waterfallHeightPx(): number {
    const usable = Math.max(120, this.effectiveTotalHeight - 24);
    return Math.max(60, usable - this.spectrumHeightPx);
  }

  get currentSpanLabel(): string {
    const hz = this.state.spanHz || 0;
    if (!hz) return 'Span';
    return this.formatSpan(hz);
  }

  get isFixedMode(): boolean {
    return this.state.mode === 'fixed' || this.state.mode === 'fixed_scroll';
  }

  get modeMenuModes(): string[] {
    if (!this.caps?.canMode || !this.caps.modes) return [];
    return this.caps.modes;
  }

  get hasModeMenu(): boolean {
    return this.modeMenuModes.length > 2;
  }

  get canToggleMode(): boolean {
    if (!this.caps?.canMode || !this.caps.modes || this.hasModeMenu) return false;
    const hasCenter = this.caps.modes.some(m => m === 'center' || m === 'center_scroll');
    const hasFixed = this.caps.modes.some(m => m === 'fixed' || m === 'fixed_scroll');
    return hasCenter && hasFixed;
  }

  formatMode(mode?: string): string {
    switch (mode) {
      case 'fixed':
      case 'fixed_scroll':
        return 'Fixed';
      case 'cursor':
        return 'Cursor';
      case 'center':
      case 'center_scroll':
      default:
        return 'Center';
    }
  }

  formatSpan(hz: number): string {
    if (hz >= 1_000_000) return `${+(hz / 1_000_000).toFixed(2)}M`;
    if (hz >= 1_000) return `${+(hz / 1_000).toFixed(1)}k`;
    return `${hz}Hz`;
  }

  // --- Controls ---

  onSelectSpan(hz: number) {
    this.spectrum.setSpan(hz);
  }

  onSelectMode(mode: string) {
    this.spectrum.setMode(mode);
  }

  onToggleMode() {
    if (this.isFixedMode) {
      this.spectrum.setMode('center');
    } else {
      this.spectrum.setMode('fixed');
    }
  }

  onSelectRef(db: number) {
    this.spectrum.setRef(db);
  }

  onToggleHold() {
    this.spectrum.setHold(!this.state.hold);
  }

  onSelectScope(id: number) {
    this.spectrum.setScope(id);
  }

  toggleTheatre() {
    this.theatreMode = !this.theatreMode;
    this.theatreChange.emit(this.theatreMode);
    this.cdr.markForCheck();
    setTimeout(() => {
      this.zone.runOutsideAngular(() => {
        this.resizeCanvases();
        this.dirtySpectrum = true;
        this.drawAxis();
      });
    }, 220);
  }

  setPalette(id: PaletteId) {
    this.prefs.palette = id;
    this.buildPalette(id);
    this.savePrefs();
    this.dirtySpectrum = true;
    this.cdr.markForCheck();
  }

  onPrefsChanged() {
    if (this.prefs.maxLevel <= this.prefs.minLevel + 10) {
      this.prefs.maxLevel = Math.min(255, this.prefs.minLevel + 10);
    }
    if (!this.prefs.peakHold) {
      this.peakHoldBuf = null;
    }
    this.savePrefs();
    this.dirtySpectrum = true;
    this.cdr.markForCheck();
  }

  clearPeakHold() {
    this.peakHoldBuf = null;
    this.dirtySpectrum = true;
  }

  // --- Pointer interactions on spectrum & waterfall ---

  onCanvasPointerDown(ev: PointerEvent) {
    if (ev.button !== 0 || !this.axisValid) return;
    this.draggingTune = true;
    this.tuneFromPointer(ev);
    window.addEventListener('pointermove', this.onWindowPointerMove);
    window.addEventListener('pointerup', this.onWindowPointerUp);
  }

  onCanvasPointerMove(ev: PointerEvent) {
    const rect = this.stageEl.nativeElement.getBoundingClientRect();
    if (rect.width <= 0) return;
    const norm = Math.max(0, Math.min(1, (ev.clientX - rect.left) / rect.width));
    this.hoverNormX = norm;
    this.hoverClientY = ev.clientY - rect.top;
    this.dirtySpectrum = true;
  }

  onCanvasPointerLeave() {
    if (!this.draggingTune) {
      this.hoverNormX = null;
      this.dirtySpectrum = true;
    }
  }

  onCanvasWheel(ev: WheelEvent) {
    if (!this.axisValid) return;
    ev.preventDefault();
    const step = this.prefs.tuneStepHz > 0 ? this.prefs.tuneStepHz : 500;
    const dir = ev.deltaY < 0 ? 1 : -1;
    this.rig.adjustFreq(dir * step);
  }

  onSplitPointerDown(ev: PointerEvent) {
    ev.preventDefault();
    this.draggingSplit = true;
    window.addEventListener('pointermove', this.onWindowPointerMove);
    window.addEventListener('pointerup', this.onWindowPointerUp);
  }

  onHeightPointerDown(ev: PointerEvent) {
    ev.preventDefault();
    if (this.theatreMode) {
      this.theatreMode = false;
      this.theatreChange.emit(false);
    }
    this.draggingHeight = true;
    this.dragStartY = ev.clientY;
    this.dragStartHeight = this.prefs.totalHeight;
    window.addEventListener('pointermove', this.onWindowPointerMove);
    window.addEventListener('pointerup', this.onWindowPointerUp);
  }

  private onWindowPointerMove = (ev: PointerEvent) => {
    if (this.draggingTune) {
      this.onCanvasPointerMove(ev);
      this.tuneFromPointer(ev);
      return;
    }
    if (this.draggingSplit) {
      const rect = this.stageEl.nativeElement.getBoundingClientRect();
      const usable = Math.max(120, rect.height - 24);
      const y = ev.clientY - rect.top;
      const ratio = Math.max(0.2, Math.min(0.8, y / usable));
      this.prefs.splitRatio = ratio;
      this.zone.run(() => this.cdr.markForCheck());
      this.resizeCanvases();
      this.dirtySpectrum = true;
      return;
    }
    if (this.draggingHeight) {
      const dy = ev.clientY - this.dragStartY;
      const maxH = Math.round(window.innerHeight * 0.75);
      this.prefs.totalHeight = Math.max(200, Math.min(maxH, Math.round(this.dragStartHeight + dy)));
      this.zone.run(() => this.cdr.markForCheck());
      this.resizeCanvases();
      this.dirtySpectrum = true;
    }
  };

  private onWindowPointerUp = () => {
    const needSave = this.draggingSplit || this.draggingHeight;
    this.draggingTune = false;
    this.draggingSplit = false;
    this.draggingHeight = false;
    window.removeEventListener('pointermove', this.onWindowPointerMove);
    window.removeEventListener('pointerup', this.onWindowPointerUp);
    if (needSave) {
      this.savePrefs();
    }
  };

  private tuneFromPointer(ev: PointerEvent) {
    if (!this.axisValid) return;
    const rect = this.stageEl.nativeElement.getBoundingClientRect();
    if (rect.width <= 0) return;
    const norm = Math.max(0, Math.min(1, (ev.clientX - rect.left) / rect.width));
    let targetHz = this.lowFreqHz + norm * (this.highFreqHz - this.lowFreqHz);
    if (this.prefs.tuneStepHz > 0) {
      targetHz = Math.round(targetHz / this.prefs.tuneStepHz) * this.prefs.tuneStepHz;
    } else {
      targetHz = Math.round(targetHz);
    }
    if (targetHz > 0) {
      this.zone.run(() => this.rig.setFrequencyHz(targetHz));
    }
  }

  // --- Frame processing & rendering ---

  private onFrame(frame: SpectrumFrame) {
    this.frameCounter++;
    this.latestFrame = frame;

    if (frame.axisKnown) {
      if (frame.fixedMode) {
        this.lowFreqHz = frame.freqA;
        this.highFreqHz = frame.freqB;
      } else {
        this.lowFreqHz = frame.freqA - frame.freqB / 2;
        this.highFreqHz = frame.freqA + frame.freqB / 2;
      }
      this.axisValid = this.highFreqHz > this.lowFreqHz;
    }

    const n = frame.bins.length;
    if (n === 0) return;

    // 1. Optional 5-tap frequency-axis Gaussian blur [1, 4, 6, 4, 1]/16
    const src = new Float32Array(n);
    if (this.prefs.freqBlur && n >= 5) {
      src[0] = frame.bins[0];
      src[1] = (frame.bins[0] + 2 * frame.bins[1] + frame.bins[2]) * 0.25;
      for (let i = 2; i < n - 2; i++) {
        src[i] =
          (frame.bins[i - 2] +
            4 * frame.bins[i - 1] +
            6 * frame.bins[i] +
            4 * frame.bins[i + 1] +
            frame.bins[i + 2]) /
          16;
      }
      src[n - 2] = (frame.bins[n - 3] + 2 * frame.bins[n - 2] + frame.bins[n - 1]) * 0.25;
      src[n - 1] = frame.bins[n - 1];
    } else {
      for (let i = 0; i < n; i++) src[i] = frame.bins[i];
    }

    // 2. Asymmetric attack/decay temporal smoothing using frame timestamp delta
    const dtSec =
      this.lastTsMs >= 0 && frame.tsMs > this.lastTsMs
        ? Math.min(0.5, (frame.tsMs - this.lastTsMs) / 1000)
        : 0.05;
    this.lastTsMs = frame.tsMs;

    if (!this.smoothed || this.smoothed.length !== n) {
      this.smoothed = new Float32Array(src);
    } else if (this.prefs.smoothing > 0) {
      const attackTau = 0.04;
      const decayTaus = [0, 0.14, 0.28, 0.55];
      const decayTau = decayTaus[Math.min(3, this.prefs.smoothing)];
      const aAttack = 1 - Math.exp(-dtSec / attackTau);
      const aDecay = 1 - Math.exp(-dtSec / decayTau);
      const sm = this.smoothed;
      for (let i = 0; i < n; i++) {
        const v = src[i];
        const prev = sm[i];
        const alpha = v >= prev ? aAttack : aDecay;
        sm[i] = prev + (v - prev) * alpha;
      }
    } else {
      this.smoothed.set(src);
    }

    // 3. Peak hold buffer (optional)
    if (this.prefs.peakHold) {
      if (!this.peakHoldBuf || this.peakHoldBuf.length !== n) {
        this.peakHoldBuf = new Float32Array(this.smoothed);
      } else {
        const decayPerFrame = dtSec * 14;
        for (let i = 0; i < n; i++) {
          const v = this.smoothed[i];
          const p = this.peakHoldBuf[i] - decayPerFrame;
          this.peakHoldBuf[i] = v > p ? v : Math.max(0, p);
        }
      }
    }

    // 4. Auto level (2% / 98% percentiles with asymmetric hysteresis)
    if (this.prefs.autoLevel) {
      const hist = new Uint16Array(256);
      const sm = this.smoothed;
      for (let i = 0; i < n; i++) {
        const b = Math.max(0, Math.min(255, Math.round(sm[i])));
        hist[b]++;
      }
      const pLowTarget = Math.max(1, Math.floor(n * 0.05));
      const pHighTarget = Math.max(1, Math.floor(n * 0.99));
      let acc = 0;
      let pLow = 0;
      let pHigh = 255;
      for (let i = 0; i < 256; i++) {
        acc += hist[i];
        if (acc >= pLowTarget) {
          pLow = i;
          break;
        }
      }
      acc = 0;
      for (let i = 0; i < 256; i++) {
        acc += hist[i];
        if (acc >= pHighTarget) {
          pHigh = i;
          break;
        }
      }
      // Leave slight floor margin and headroom so noise floor stays dark & peaks don't clip
      const targetMin = Math.max(0, pLow - 6);
      const targetMax = Math.min(255, Math.max(targetMin + 64, pHigh + 18));
      if (!this.autoInit) {
        this.autoMin = targetMin;
        this.autoMax = targetMax;
        this.autoInit = true;
      } else {
        this.autoMin += (targetMin - this.autoMin) * (targetMin < this.autoMin ? 0.15 : 0.04);
        this.autoMax += (targetMax - this.autoMax) * (targetMax > this.autoMax ? 0.25 : 0.03);
      }
    }

    // 5. Push row into waterfall strip stack (unless radio hold is active)
    if (!this.state.hold && !frame.txPaused) {
      this.pushWaterfallRow(this.smoothed);
    }

    this.dirtySpectrum = true;
  }

  private getDisplayRange(): [number, number] {
    if (this.prefs.autoLevel) {
      return [this.autoMin, Math.max(this.autoMin + 32, this.autoMax)];
    }
    return [this.prefs.minLevel, Math.max(this.prefs.minLevel + 10, this.prefs.maxLevel)];
  }

  private resizeCanvases() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const stageWidth = Math.max(100, Math.floor(this.stageEl.nativeElement.clientWidth));

    const specCanvas = this.specCanvasRef.nativeElement;
    const specH = this.spectrumHeightPx;
    specCanvas.width = Math.floor(stageWidth * dpr);
    specCanvas.height = Math.floor(specH * dpr);
    specCanvas.style.width = `${stageWidth}px`;
    specCanvas.style.height = `${specH}px`;

    const axisCanvas = this.axisCanvasRef.nativeElement;
    axisCanvas.width = Math.floor(stageWidth * dpr);
    axisCanvas.height = Math.floor(24 * dpr);
    axisCanvas.style.width = `${stageWidth}px`;
    axisCanvas.style.height = `24px`;
  }

  private drawSpectrum() {
    const canvas = this.specCanvasRef.nativeElement;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = canvas.width / dpr;
    const h = canvas.height / dpr;
    ctx.save();
    ctx.scale(dpr, dpr);

    // Background
    ctx.fillStyle = '#090e17';
    ctx.fillRect(0, 0, w, h);

    // Horizontal grid & dB labels
    const rows = 4;
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.14)';
    ctx.lineWidth = 1;
    ctx.font = '10px "Roboto Mono", monospace';
    ctx.fillStyle = 'rgba(203, 213, 225, 0.82)';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';

    const minDb = this.caps?.signalMinDb ?? -60;
    const maxDb = this.caps?.signalMaxDb ?? 0;

    for (let i = 1; i < rows; i++) {
      const y = Math.round((h * i) / rows) + 0.5;
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(w, y);
      ctx.stroke();

      const db = Math.round(maxDb - ((maxDb - minDb) * i) / rows);
      ctx.fillText(`${db} dB`, 6, y + 3);
    }

    // Vertical grid aligned with frequency ticks
    if (this.axisValid) {
      const ticks = this.computeFrequencyTicks(w);
      ctx.strokeStyle = 'rgba(148, 163, 184, 0.11)';
      for (const t of ticks) {
        const x = Math.round(t.x) + 0.5;
        ctx.beginPath();
        ctx.moveTo(x, 0);
        ctx.lineTo(x, h);
        ctx.stroke();
      }
    }

    // Current VFO passband shading & carrier line
    const vfoHz = this.rig.frequency$.value;
    if (this.axisValid && vfoHz >= this.lowFreqHz && vfoHz <= this.highFreqHz) {
      const span = this.highFreqHz - this.lowFreqHz;
      const vfoX = ((vfoHz - this.lowFreqHz) / span) * w;
      const [pbLow, pbHigh] = this.getPassbandOffsets(this.rig.mode$.value, this.rig.passband$.value);
      const x1 = ((vfoHz + pbLow - this.lowFreqHz) / span) * w;
      const x2 = ((vfoHz + pbHigh - this.lowFreqHz) / span) * w;

      ctx.fillStyle = 'rgba(56, 189, 248, 0.16)';
      ctx.fillRect(Math.min(x1, x2), 0, Math.max(2, Math.abs(x2 - x1)), h);

      ctx.strokeStyle = 'rgba(248, 113, 113, 0.9)';
      ctx.lineWidth = 1.25;
      ctx.beginPath();
      ctx.moveTo(Math.round(vfoX) + 0.5, 0);
      ctx.lineTo(Math.round(vfoX) + 0.5, h);
      ctx.stroke();
    }

    // Spectrum trace
    const sm = this.smoothed;
    if (sm && sm.length > 1) {
      const [lo, hi] = this.getDisplayRange();
      const invSpan = 1 / Math.max(1, hi - lo);
      const n = sm.length;
      const padTop = 8;
      const plotH = Math.max(10, h - padTop - 2);

      // Peak hold trace
      if (this.prefs.peakHold && this.peakHoldBuf && this.peakHoldBuf.length === n) {
        ctx.beginPath();
        for (let i = 0; i < n; i++) {
          const x = (i / (n - 1)) * w;
          const norm = Math.max(0, Math.min(1, (this.peakHoldBuf[i] - lo) * invSpan));
          const y = padTop + (1 - norm) * plotH;
          if (i === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.strokeStyle = 'rgba(251, 191, 36, 0.55)';
        ctx.lineWidth = 1;
        ctx.stroke();
      }

      // Main filled trace
      ctx.beginPath();
      for (let i = 0; i < n; i++) {
        const x = (i / (n - 1)) * w;
        const norm = Math.max(0, Math.min(1, (sm[i] - lo) * invSpan));
        const y = padTop + (1 - norm) * plotH;
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }

      // Stroke bright cyan line
      ctx.strokeStyle = '#38bdf8';
      ctx.lineWidth = 1.5;
      ctx.stroke();

      // Fill gradient underneath
      ctx.lineTo(w, h);
      ctx.lineTo(0, h);
      ctx.closePath();
      const grad = ctx.createLinearGradient(0, padTop, 0, h);
      grad.addColorStop(0, 'rgba(56, 189, 248, 0.42)');
      grad.addColorStop(0.65, 'rgba(14, 165, 233, 0.14)');
      grad.addColorStop(1, 'rgba(14, 165, 233, 0.02)');
      ctx.fillStyle = grad;
      ctx.fill();
    }

    // Hover crosshair & frequency readout pill
    if (this.hoverNormX !== null && this.axisValid) {
      const hx = Math.round(this.hoverNormX * w) + 0.5;
      ctx.strokeStyle = 'rgba(226, 232, 240, 0.45)';
      ctx.setLineDash([3, 3]);
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(hx, 0);
      ctx.lineTo(hx, h);
      ctx.stroke();
      ctx.setLineDash([]);

      const hoverHz = this.lowFreqHz + this.hoverNormX * (this.highFreqHz - this.lowFreqHz);
      let label = `${(hoverHz / 1_000_000).toFixed(6)} MHz`;
      if (vfoHz > 0) {
        const diffKhz = (hoverHz - vfoHz) / 1000;
        const sign = diffKhz >= 0 ? '+' : '';
        label += ` (${sign}${diffKhz.toFixed(1)}k)`;
      }
      ctx.font = '11px "Roboto Mono", monospace';
      const tw = ctx.measureText(label).width;
      const boxW = tw + 12;
      const boxH = 20;
      let bx = hx + 10;
      if (bx + boxW > w - 6) bx = hx - boxW - 10;
      const by = Math.max(6, Math.min(h - boxH - 6, this.hoverClientY - 10));

      ctx.fillStyle = 'rgba(15, 23, 42, 0.88)';
      ctx.strokeStyle = 'rgba(148, 163, 184, 0.35)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.roundRect(bx, by, boxW, boxH, 4);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = '#f1f5f9';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText(label, bx + 6, by + boxH / 2);
    }

    ctx.restore();
  }

  private drawAxis() {
    const canvas = this.axisCanvasRef.nativeElement;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = canvas.width / dpr;
    const h = canvas.height / dpr;

    ctx.save();
    ctx.scale(dpr, dpr);
    ctx.fillStyle = '#111827';
    ctx.fillRect(0, 0, w, h);

    ctx.strokeStyle = 'rgba(148, 163, 184, 0.25)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(0, 0.5);
    ctx.lineTo(w, 0.5);
    ctx.moveTo(0, h - 0.5);
    ctx.lineTo(w, h - 0.5);
    ctx.stroke();

    if (this.axisValid) {
      const ticks = this.computeFrequencyTicks(w);
      ctx.font = '10.5px "Roboto Mono", monospace';
      ctx.fillStyle = '#cbd5e1';
      ctx.strokeStyle = 'rgba(148, 163, 184, 0.55)';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';

      for (const t of ticks) {
        const x = Math.round(t.x) + 0.5;
        ctx.beginPath();
        ctx.moveTo(x, 0);
        ctx.lineTo(x, 5);
        ctx.stroke();
        if (t.x > 36 && t.x < w - 36) {
          ctx.fillText(t.label, t.x, h / 2 + 1);
        }
      }
    } else {
      ctx.font = '10.5px "Roboto Mono", monospace';
      ctx.fillStyle = 'rgba(148, 163, 184, 0.6)';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('Drag to resize spectrum / waterfall split', w / 2, h / 2);
    }

    ctx.restore();
  }

  private computeFrequencyTicks(widthPx: number): { x: number; label: string }[] {
    const span = this.highFreqHz - this.lowFreqHz;
    if (span <= 0 || widthPx <= 0) return [];
    const targetCount = Math.max(3, Math.floor(widthPx / 115));
    const rawStep = span / targetCount;
    const niceSteps = [
      250, 500, 1000, 2000, 2500, 5000, 10000, 20000, 25000, 50000, 100000, 200000, 250000, 500000,
      1000000,
    ];
    let step = niceSteps[niceSteps.length - 1];
    for (const s of niceSteps) {
      if (s >= rawStep) {
        step = s;
        break;
      }
    }
    const decimals = step < 1000 ? 4 : step < 10000 ? 3 : 2;
    const first = Math.ceil(this.lowFreqHz / step) * step;
    const ticks: { x: number; label: string }[] = [];
    for (let f = first; f <= this.highFreqHz; f += step) {
      const x = ((f - this.lowFreqHz) / span) * widthPx;
      ticks.push({ x, label: (f / 1_000_000).toFixed(decimals) });
    }
    return ticks;
  }

  // --- Waterfall strip-stack rendering (zero-copy CSS translateY) ---

  private pushWaterfallRow(values: Float32Array) {
    const n = values.length;
    if (n === 0) return;
    const vp = this.wfViewportRef.nativeElement;

    if (this.wfBinsWidth !== n) {
      this.wfBinsWidth = n;
      this.clearWaterfall();
    }

    if (this.wfStrips.length === 0 || this.wfStrips[0].rowsFilled >= WF_STRIP_ROWS) {
      const strip = this.createWFStrip(n);
      this.wfStrips.unshift(strip);
      vp.appendChild(strip.canvas);
    }

    const head = this.wfStrips[0];
    // Write newest line at row index (WF_STRIP_ROWS - 1 - rowsFilled) so top of viewport is always newest!
    const rowY = WF_STRIP_ROWS - 1 - head.rowsFilled;
    const rowOffset = rowY * n;
    const [lo, hi] = this.getDisplayRange();
    const scale = 255 / Math.max(1, hi - lo);
    const lut = this.paletteLUT;
    const buf32 = head.buf32;

    for (let i = 0; i < n; i++) {
      let idx = Math.round((values[i] - lo) * scale);
      if (idx < 0) idx = 0;
      else if (idx > 255) idx = 255;
      buf32[rowOffset + i] = lut[idx];
    }

    head.ctx.putImageData(head.imgData, 0, 0, 0, rowY, n, 1);
    head.rowsFilled++;

    // Position all strips via GPU-accelerated translateY
    const viewH = vp.clientHeight || this.waterfallHeightPx;
    let yCursor = head.rowsFilled - WF_STRIP_ROWS;
    for (let s = 0; s < this.wfStrips.length; s++) {
      const st = this.wfStrips[s];
      st.canvas.style.transform = `translate3d(0, ${yCursor}px, 0)`;
      yCursor += WF_STRIP_ROWS;
    }

    // Recycle strips that scrolled completely past viewport bottom
    while (this.wfStrips.length > 2) {
      const oldestTop = (this.wfStrips.length - 1) * WF_STRIP_ROWS + (head.rowsFilled - WF_STRIP_ROWS);
      if (oldestTop > viewH + WF_STRIP_ROWS) {
        const removed = this.wfStrips.pop()!;
        removed.canvas.remove();
      } else {
        break;
      }
    }
  }

  private createWFStrip(bins: number): WFStrip {
    const canvas = document.createElement('canvas');
    canvas.width = bins;
    canvas.height = WF_STRIP_ROWS;
    canvas.className = 'wf-strip';
    const ctx = canvas.getContext('2d', { alpha: false })!;
    const imgData = ctx.createImageData(bins, WF_STRIP_ROWS);
    const buf32 = new Uint32Array(imgData.data.buffer);
    buf32.fill(0xff170e09); // #090e17 in ABGR little-endian
    ctx.putImageData(imgData, 0, 0);
    return { canvas, ctx, imgData, buf32, rowsFilled: 0 };
  }

  private clearWaterfall() {
    for (const st of this.wfStrips) {
      st.canvas.remove();
    }
    this.wfStrips = [];
  }

  // --- Overlay helpers for waterfall (direct DOM updates outside Angular CD) ---

  private updateWaterfallOverlays() {
    const vfoEl = this.wfVfoLineRef?.nativeElement;
    if (vfoEl) {
      const f = this.rig.frequency$.value;
      if (this.axisValid && f >= this.lowFreqHz && f <= this.highFreqHz) {
        const pct = ((f - this.lowFreqHz) / (this.highFreqHz - this.lowFreqHz)) * 100;
        vfoEl.style.display = 'block';
        vfoEl.style.left = `${pct}%`;
      } else {
        vfoEl.style.display = 'none';
      }
    }

    const hoverEl = this.wfHoverLineRef?.nativeElement;
    if (hoverEl) {
      if (this.hoverNormX !== null && this.axisValid) {
        hoverEl.style.display = 'block';
        hoverEl.style.left = `${this.hoverNormX * 100}%`;
      } else {
        hoverEl.style.display = 'none';
      }
    }
  }

  private getPassbandOffsets(mode: string, widthHz: number): [number, number] {
    const m = (mode || '').toUpperCase();
    const w = widthHz > 0 ? widthHz : this.defaultPassband(m);
    if (m === 'USB' || m === 'PKTUSB') return [100, w];
    if (m === 'LSB' || m === 'PKTLSB') return [-w, -100];
    return [-w / 2, w / 2];
  }

  private defaultPassband(mode: string): number {
    switch (mode) {
      case 'CW':
      case 'CWR':
        return 500;
      case 'RTTY':
      case 'RTTYR':
        return 500;
      case 'AM':
        return 6000;
      case 'FM':
        return 12000;
      case 'WFM':
        return 150000;
      default:
        return 2700;
    }
  }

  // --- Color Palettes (ABGR uint32 for little-endian ImageData) ---

  private buildPalette(id: PaletteId) {
    const stopsMap: Record<PaletteId, [number, number, number, number][]> = {
      turbo: [
        [0.0, 9, 14, 28],
        [0.18, 30, 64, 175],
        [0.36, 14, 165, 233],
        [0.54, 34, 197, 94],
        [0.72, 234, 179, 8],
        [0.88, 249, 115, 22],
        [1.0, 239, 68, 68],
      ],
      viridis: [
        [0.0, 12, 10, 28],
        [0.25, 68, 1, 84],
        [0.45, 59, 82, 139],
        [0.65, 33, 145, 140],
        [0.85, 94, 201, 98],
        [1.0, 253, 231, 37],
      ],
      classic: [
        [0.0, 6, 12, 24],
        [0.25, 10, 36, 114],
        [0.5, 0, 180, 216],
        [0.72, 74, 222, 128],
        [0.88, 250, 204, 21],
        [1.0, 239, 68, 68],
      ],
      ice: [
        [0.0, 6, 12, 22],
        [0.35, 12, 46, 86],
        [0.65, 14, 140, 196],
        [0.88, 125, 211, 252],
        [1.0, 240, 249, 255],
      ],
      hot: [
        [0.0, 8, 8, 12],
        [0.3, 120, 12, 12],
        [0.6, 220, 68, 12],
        [0.85, 250, 190, 24],
        [1.0, 255, 255, 235],
      ],
      gray: [
        [0.0, 10, 12, 16],
        [1.0, 245, 248, 252],
      ],
    };

    const stops = stopsMap[id] || stopsMap.turbo;
    for (let i = 0; i < 256; i++) {
      const t = i / 255;
      let s0 = stops[0];
      let s1 = stops[stops.length - 1];
      for (let k = 0; k < stops.length - 1; k++) {
        if (t >= stops[k][0] && t <= stops[k + 1][0]) {
          s0 = stops[k];
          s1 = stops[k + 1];
          break;
        }
      }
      const span = Math.max(1e-6, s1[0] - s0[0]);
      const f = Math.max(0, Math.min(1, (t - s0[0]) / span));
      const r = Math.round(s0[1] + (s1[1] - s0[1]) * f);
      const g = Math.round(s0[2] + (s1[2] - s0[2]) * f);
      const b = Math.round(s0[3] + (s1[3] - s0[3]) * f);
      this.paletteLUT[i] = (255 << 24) | (b << 16) | (g << 8) | r;
    }
  }

  // --- Persistence ---

  private loadPrefs(): SpectrumPrefs {
    try {
      const raw = localStorage.getItem(PREFS_KEY);
      if (raw) {
        return { ...DEFAULT_PREFS, ...JSON.parse(raw) };
      }
    } catch {
      // ignore
    }
    return { ...DEFAULT_PREFS };
  }

  private savePrefs() {
    try {
      localStorage.setItem(PREFS_KEY, JSON.stringify(this.prefs));
    } catch {
      // ignore
    }
  }
}
