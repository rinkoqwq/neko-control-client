import { Injectable, OnDestroy, inject } from '@angular/core';
import { BehaviorSubject } from 'rxjs';
import { LogService } from './log.service';
import { RecordingService } from './recording.service';

export interface RigFunctionState {
  [name: string]: boolean;
}

export interface RigLevelState {
  [name: string]: number;
}

export interface MeterState {
  strength: number;
  strengthText: string;
  swr: number;
  alc: number;
}

export interface FuncCap {
  name: string;
  canSet: boolean;
}

export interface LevelCap {
  name: string;
  isFloat: boolean;
  readOnly: boolean;
  canSet: boolean;
}

@Injectable({ providedIn: 'root' })
export class RigService implements OnDestroy {
  private ws: WebSocket | null = null;
  private reconnectTimer: any = null;

  // Frequency anti-bounce / coalescing state
  private static readonly FREQ_COALESCE_MS = 60;
  private static readonly FREQ_LOCK_TIMEOUT_MS = 2500;
  private freqSeq = 0;
  private ackedFreqSeq = 0;
  private freqLockUntil = 0;
  private lastFreqSentAt = 0;
  private pendingFreqHz: number | null = null;
  private pendingFreqSeq = 0;
  private freqSendTimer: ReturnType<typeof setTimeout> | null = null;

  readonly status$ = new BehaviorSubject<'connected' | 'connecting' | 'disconnected'>('disconnected');
  readonly frequency$ = new BehaviorSubject<number>(0);
  readonly ptt$ = new BehaviorSubject<boolean>(false);
  readonly mode$ = new BehaviorSubject<string>('USB');
  readonly vfo$ = new BehaviorSubject<string>('VFOA');
  readonly functions$ = new BehaviorSubject<RigFunctionState>({});
  readonly levels$ = new BehaviorSubject<RigLevelState>({});
  readonly meters$ = new BehaviorSubject<MeterState>({ strength: 0, strengthText: 'S0', swr: 1.0, alc: 0 });
  readonly funcCaps$ = new BehaviorSubject<FuncCap[]>([]);
  readonly levelCaps$ = new BehaviorSubject<LevelCap[]>([]);
  readonly allFuncCaps$ = new BehaviorSubject<FuncCap[]>([]);
  readonly allLevelCaps$ = new BehaviorSubject<LevelCap[]>([]);
  readonly activeProfileId$ = new BehaviorSubject<number>(0);
  readonly spectrumAvailable$ = new BehaviorSubject<boolean>(false);
  readonly passband$ = new BehaviorSubject<number>(0);

  private static readonly SMETER_THRESHOLDS = [-54, -48, -42, -36, -30, -24, -18, -12, -6, 0];
  private static readonly AGC_LABELS = ['OFF', 'SUPERFAST', 'FAST', 'SLOW', 'USER', 'MEDIUM', 'AUTO'];
  static readonly PERCENT_LEVELS = ['AF', 'RF', 'SQL', 'APF', 'NR', 'NB', 'RFPOWER'];

  private recordingService = inject(RecordingService);

  constructor(private log: LogService) {
    this.connect();
  }

  ngOnDestroy() {
    if (this.reconnectTimer) clearTimeout(this.reconnectTimer);
    this.resetFreqQueue();
    this.ws?.close();
  }

  private connect() {
    if (this.ws && this.ws.readyState <= WebSocket.OPEN) return;
    const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
    this.ws = new WebSocket(`${proto}//${location.host}/rig`);
    this.status$.next('connecting');

    this.ws.onopen = () => {
      this.status$.next('connected');
      this.log.addLog('[Rig] Connected', 'success');
      if (this.reconnectTimer) { clearTimeout(this.reconnectTimer); this.reconnectTimer = null; }
    };

    this.ws.onmessage = (event) => {
      let data: any;
      try { data = JSON.parse(event.data); } catch { return; }
      if (data.type === 'error') { this.log.addLog('[Rig] Error: ' + data.message, 'error'); return; }
      if (data.type === 'ack') {
        if (data.cmd === 'setFreq' && typeof data.seq === 'number') {
          if (data.seq > this.ackedFreqSeq) {
            this.ackedFreqSeq = data.seq;
          }
          if (this.ackedFreqSeq >= this.freqSeq && this.pendingFreqHz === null) {
            this.freqLockUntil = 0;
          }
        }
        return;
      }
      if (data.type === 'playback') {
        this.recordingService.playbackState$.next({ state: data.state, id: data.id, name: data.name });
        return;
      }
      if (data.type === 'caps') {
        this.allFuncCaps$.next(data.allFuncs || []);
        this.allLevelCaps$.next(data.allLevels || []);
        this.funcCaps$.next(data.funcs || []);
        this.levelCaps$.next(data.levels || []);
        this.activeProfileId$.next(data.activeProfile || 0);
        this.spectrumAvailable$.next(Boolean(data.spectrumAvailable));
        return;
      }
      if (data.data) this.updateState(data.data);
    };

    this.ws.onclose = () => {
      this.resetFreqQueue();
      this.status$.next('disconnected');
      this.log.addLog('[Rig] Disconnected, retrying in 5s...', 'warn');
      this.scheduleReconnect();
    };

    this.ws.onerror = () => this.log.addLog('[Rig] Connection error', 'error');
  }

  private scheduleReconnect() {
    if (this.reconnectTimer) return;
    this.reconnectTimer = setTimeout(() => { this.reconnectTimer = null; this.connect(); }, 5000);
  }

  private send(obj: any) {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify(obj));
  }

  private updateState(items: any[]) {
    const funcs = { ...this.functions$.value };
    const lvls = { ...this.levels$.value };
    const meters = { ...this.meters$.value };
    let funcsChanged = false, lvlsChanged = false, metersChanged = false;

    for (const item of items) {
      switch (item.param) {
        case 'frequency':
          if (!this.isFreqLocked()) {
            this.frequency$.next(item.value);
          }
          break;
        case 'ptt':
          this.ptt$.next(item.value !== 0);
          break;
        case 'mode':
          this.mode$.next(item.mode);
          if (typeof item.passband === 'number' && item.passband > 0) {
            this.passband$.next(item.passband);
          } else if (typeof item.width === 'number' && item.width > 0) {
            this.passband$.next(item.width);
          } else {
            this.passband$.next(0);
          }
          break;
        case 'vfo':
          this.vfo$.next(item.vfo);
          break;
        case 'function':
          funcs[item.name] = item.value === 1;
          funcsChanged = true;
          break;
        case 'level':
          this.processLevel(item, lvls, meters);
          lvlsChanged = true;
          metersChanged = true;
          break;
      }
    }

    if (funcsChanged) this.functions$.next(funcs);
    if (lvlsChanged) this.levels$.next(lvls);
    if (metersChanged) this.meters$.next(meters);
  }

  private processLevel(item: any, lvls: RigLevelState, meters: MeterState) {
    lvls[item.name] = item.value;

    if (item.name === 'STRENGTH') {
      meters.strength = item.value;
      meters.strengthText = this.convertSmeter(item.value);
    } else if (item.name === 'SWR') {
      meters.swr = item.value;
    } else if (item.name === 'ALC') {
      meters.alc = item.value;
    }
  }

  private convertSmeter(level: number): string {
    const t = RigService.SMETER_THRESHOLDS;
    for (let s = 0; s < t.length; s++) {
      if (level < t[s]) {
        const prev = s > 0 ? t[s - 1] : t[0] - 6;
        const diff = level - prev;
        return diff === 0 ? `S${s}` : `S${s}${diff > 0 ? '+' : ''}${diff}dB`;
      }
      if (level === t[s]) return `S${s}`;
    }
    return `S9+${level}dB`;
  }

  private isFreqLocked(): boolean {
    if (this.pendingFreqHz !== null) return true;
    if (this.ackedFreqSeq < this.freqSeq && Date.now() < this.freqLockUntil) {
      return true;
    }
    return false;
  }

  private resetFreqQueue() {
    if (this.freqSendTimer) {
      clearTimeout(this.freqSendTimer);
      this.freqSendTimer = null;
    }
    this.pendingFreqHz = null;
    this.pendingFreqSeq = 0;
    this.ackedFreqSeq = this.freqSeq;
    this.freqLockUntil = 0;
  }

  private queueFrequencyHz(targetHz: number) {
    const hz = Math.max(0, Math.round(targetHz));
    const seq = ++this.freqSeq;
    this.frequency$.next(hz);
    this.freqLockUntil = Date.now() + RigService.FREQ_LOCK_TIMEOUT_MS;

    const now = Date.now();
    const elapsed = now - this.lastFreqSentAt;

    // Leading edge: send immediately if idle; coalesce rapid bursts within FREQ_COALESCE_MS.
    if (this.freqSendTimer === null && elapsed >= RigService.FREQ_COALESCE_MS) {
      this.lastFreqSentAt = now;
      this.send({ type: 'setFreq', value: hz, seq });
      return;
    }

    this.pendingFreqHz = hz;
    this.pendingFreqSeq = seq;

    if (this.freqSendTimer === null) {
      const wait = Math.max(0, RigService.FREQ_COALESCE_MS - elapsed);
      this.freqSendTimer = setTimeout(() => {
        this.freqSendTimer = null;
        if (this.pendingFreqHz !== null) {
          const sendHz = this.pendingFreqHz;
          const sendSeq = this.pendingFreqSeq;
          this.pendingFreqHz = null;
          this.pendingFreqSeq = 0;
          this.lastFreqSentAt = Date.now();
          this.freqLockUntil = Date.now() + RigService.FREQ_LOCK_TIMEOUT_MS;
          this.send({ type: 'setFreq', value: sendHz, seq: sendSeq });
        }
      }, wait);
    }
  }

  // --- Commands ---
  setFrequency(mhz: number) {
    this.queueFrequencyHz(Math.round(mhz * 1_000_000));
  }

  setFrequencyHz(hz: number) {
    this.queueFrequencyHz(hz);
  }

  adjustFreq(deltaHz: number) {
    const currentHz = Math.round(this.frequency$.value);
    this.queueFrequencyHz(currentHz + Math.round(deltaHz));
  }

  togglePTT() {
    const next = !this.ptt$.value;
    this.ptt$.next(next);
    this.send({ type: 'setPTT', value: next ? 1 : 0 });
  }

  setMode(mode: string) {
    this.mode$.next(mode);
    this.passband$.next(0);
    this.send({ type: 'setMode', mode, passband: -1 });
  }
  setVFO(vfo: string) { this.send({ type: 'setVFO', vfo }); }
  setFunc(fn: string, on: boolean) { this.send({ type: 'setFunc', func: fn, value: on ? 1 : 0 }); }
  setLevel(level: string, value: number) { this.send({ type: 'setLevel', level, value }); }

  async sendCommand(command: string): Promise<string> {
    const res = await fetch('/api/rig/send-command', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ command }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'send failed');
    return data.reply || '';
  }

  static getAgcLabel(value: number): string {
    return RigService.AGC_LABELS[Math.round(value)] || 'OFF';
  }
}
