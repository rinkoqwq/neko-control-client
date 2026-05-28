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

  private static readonly SMETER_THRESHOLDS = [-54, -48, -42, -36, -30, -24, -18, -12, -6, 0];
  private static readonly AGC_LABELS = ['OFF', 'SUPERFAST', 'FAST', 'SLOW', 'USER', 'MEDIUM', 'AUTO'];
  static readonly PERCENT_LEVELS = ['AF', 'RF', 'SQL', 'APF', 'NR', 'NB', 'RFPOWER'];

  private recordingService = inject(RecordingService);

  constructor(private log: LogService) {
    this.connect();
  }

  ngOnDestroy() {
    if (this.reconnectTimer) clearTimeout(this.reconnectTimer);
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
        return;
      }
      if (data.data) this.updateState(data.data);
    };

    this.ws.onclose = () => {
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
          this.frequency$.next(item.value);
          break;
        case 'ptt':
          this.ptt$.next(item.value !== 0);
          break;
        case 'mode':
          this.mode$.next(item.mode);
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

  // --- Commands ---
  setFrequency(mhz: number) {
    this.send({ type: 'setFreq', value: Math.round(mhz * 1_000_000) });
  }

  adjustFreq(deltaHz: number) {
    const current = this.frequency$.value / 1_000_000;
    const newFreq = current + deltaHz / 1_000_000;
    this.frequency$.next(newFreq * 1_000_000);
    this.setFrequency(newFreq);
  }

  togglePTT() {
    const next = !this.ptt$.value;
    this.ptt$.next(next);
    this.send({ type: 'setPTT', value: next ? 1 : 0 });
  }

  setMode(mode: string) { this.send({ type: 'setMode', mode, passband: -1 }); }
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
