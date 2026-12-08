import { Injectable, NgZone, OnDestroy } from '@angular/core';
import { BehaviorSubject, Subject } from 'rxjs';

export interface SpectrumScopeInfo {
  id: number;
  name: string;
}

export interface SpectrumCaps {
  source: string;
  bins: number;
  nominalFps: number;
  scopes?: SpectrumScopeInfo[];
  modes?: string[];
  spansHz?: number[];
  canHold: boolean;
  canMode: boolean;
  canSpan: boolean;
  canRef: boolean;
  signalMinDb: number;
  signalMaxDb: number;
}

export interface SpectrumSourceState {
  scopeId: number;
  mode?: string;
  spanHz?: number;
  refDb: number;
  hold: boolean;
}

export interface SpectrumHello {
  active: boolean;
  caps: SpectrumCaps;
  state: SpectrumSourceState;
}

export interface SpectrumFrame {
  seq: number;
  tsMs: number;
  axisKnown: boolean;
  fixedMode: boolean;
  txPaused: boolean;
  scopeId: number;
  freqA: number; // centerHz (center mode) or lowEdgeHz (fixed mode)
  freqB: number; // spanHz (center mode) or highEdgeHz (fixed mode)
  bins: Uint8Array;
}

const WIRE_MAGIC = 0x5844;
const WIRE_HEADER_SIZE = 28;

@Injectable({ providedIn: 'root' })
export class SpectrumService implements OnDestroy {
  private ws: WebSocket | null = null;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private wantConnected = false;

  readonly connected$ = new BehaviorSubject<boolean>(false);
  readonly active$ = new BehaviorSubject<boolean>(false);
  readonly caps$ = new BehaviorSubject<SpectrumCaps | null>(null);
  readonly state$ = new BehaviorSubject<SpectrumSourceState>({
    scopeId: 0,
    mode: 'center',
    spanHz: 100000,
    refDb: 0,
    hold: false,
  });
  readonly error$ = new BehaviorSubject<string>('');
  readonly frame$ = new Subject<SpectrumFrame>();

  constructor(private zone: NgZone) {}

  ngOnDestroy() {
    this.disconnect();
  }

  connect() {
    this.wantConnected = true;
    if (this.ws && (this.ws.readyState === WebSocket.OPEN || this.ws.readyState === WebSocket.CONNECTING)) {
      return;
    }
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }

    const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
    const url = `${proto}//${location.host}/spectrum`;

    // Run high-frequency binary WS callbacks outside Angular zone to avoid per-frame CD.
    this.zone.runOutsideAngular(() => {
      const ws = new WebSocket(url);
      ws.binaryType = 'arraybuffer';
      this.ws = ws;

      ws.onopen = () => {
        this.zone.run(() => {
          this.connected$.next(true);
          this.error$.next('');
        });
      };

      ws.onmessage = (ev: MessageEvent) => {
        if (ev.data instanceof ArrayBuffer) {
          const frame = this.decodeBinaryFrame(ev.data);
          if (frame) {
            this.frame$.next(frame);
          }
          return;
        }
        if (typeof ev.data === 'string') {
          this.handleTextMessage(ev.data);
        }
      };

      ws.onclose = () => {
        if (this.ws === ws) {
          this.ws = null;
        }
        this.zone.run(() => {
          this.connected$.next(false);
        });
        if (this.wantConnected) {
          this.reconnectTimer = setTimeout(() => {
            this.reconnectTimer = null;
            if (this.wantConnected) {
              this.connect();
            }
          }, 2500);
        }
      };

      ws.onerror = () => {
        // onclose handles reconnect
      };
    });
  }

  disconnect() {
    this.wantConnected = false;
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.ws) {
      const ws = this.ws;
      this.ws = null;
      try {
        ws.close();
      } catch {
        // ignore
      }
    }
    this.connected$.next(false);
  }

  setSpan(spanHz: number) {
    this.sendControl({ type: 'setSpan', spanHz });
  }

  setMode(mode: string) {
    this.sendControl({ type: 'setMode', mode });
  }

  setRef(refDb: number) {
    this.sendControl({ type: 'setRef', refDb });
  }

  setHold(hold: boolean) {
    this.sendControl({ type: 'setHold', hold });
  }

  setScope(scopeId: number) {
    this.sendControl({ type: 'setScope', scopeId });
  }

  private sendControl(payload: Record<string, unknown>) {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(payload));
    }
  }

  private handleTextMessage(raw: string) {
    let msg: any;
    try {
      msg = JSON.parse(raw);
    } catch {
      return;
    }

    this.zone.run(() => {
      if (msg.type === 'hello') {
        this.active$.next(Boolean(msg.active));
        if (msg.active && msg.caps) {
          this.caps$.next(msg.caps);
        } else {
          this.caps$.next(null);
        }
        if (msg.state) {
          this.state$.next(msg.state);
        }
      } else if (msg.type === 'state' && msg.state) {
        this.state$.next(msg.state);
      } else if (msg.type === 'error' && msg.message) {
        this.error$.next(msg.message);
      }
    });
  }

  private decodeBinaryFrame(buf: ArrayBuffer): SpectrumFrame | null {
    if (buf.byteLength < WIRE_HEADER_SIZE) return null;
    const view = new DataView(buf);
    const magic = view.getUint16(0, true);
    if (magic !== WIRE_MAGIC) return null;
    const version = view.getUint8(2);
    if (version !== 1) return null;

    const flags = view.getUint8(3);
    const seq = view.getUint16(4, true);
    const binsLen = view.getUint16(6, true);
    if (buf.byteLength < WIRE_HEADER_SIZE + binsLen) return null;

    const tsMs = view.getUint32(8, true);
    const freqA = view.getFloat64(12, true);
    const freqB = view.getFloat64(20, true);
    const bins = new Uint8Array(buf, WIRE_HEADER_SIZE, binsLen);

    return {
      seq,
      tsMs,
      axisKnown: (flags & 0x01) !== 0,
      fixedMode: (flags & 0x02) !== 0,
      txPaused: (flags & 0x04) !== 0,
      scopeId: (flags >> 4) & 0x03,
      freqA,
      freqB,
      bins,
    };
  }
}
