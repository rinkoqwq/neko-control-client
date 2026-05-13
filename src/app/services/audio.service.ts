import { Injectable, OnDestroy, NgZone } from '@angular/core';
import { BehaviorSubject } from 'rxjs';
import { LogService } from './log.service';
import { WEQ8Runtime } from 'weq8';

export type AudioStatus = 'off' | 'connecting' | 'connected' | 'error';
export type AudioMode = null | 'webrtc' | 'ws';

export interface WebRTCStats {
  rtt: number;
  jitter: number;
  packetsReceived: number;
  packetsSent: number;
  packetsLost: number;
  lossRate: number;
  inboundBitrate: number;
  outboundBitrate: number;
}

export interface ServerBufferStats {
  active: boolean;
  capture?: { droppedFrames: number };
  player?: { underruns: number; overflows: number; bufferMs: number };
}

const SAMPLE_RATE = 48000;
const FRAME_DURATION_MS = 20;
const FRAME_SIZE = SAMPLE_RATE * FRAME_DURATION_MS / 1000;

@Injectable({ providedIn: 'root' })
export class AudioService implements OnDestroy {
  private pc: RTCPeerConnection | null = null;
  private ws: WebSocket | null = null;
  private localStream: MediaStream | null = null;
  private audioContext: AudioContext | null = null;
  private localAnalyser: AnalyserNode | null = null;
  private remoteAnalyser: AnalyserNode | null = null;
  private animFrameId: number | null = null;
  private activeMode: AudioMode = null;

  private wsEncoder: AudioEncoder | null = null;
  private wsDecoder: AudioDecoder | null = null;
  private captureWorkletNode: AudioWorkletNode | null = null;
  private playbackWorkletNode: AudioWorkletNode | null = null;

  private inputGainNode: GainNode | null = null;
  private outputGainNode: GainNode | null = null;
  weq8Runtime: WEQ8Runtime | null = null;

  private statsTimer: ReturnType<typeof setInterval> | null = null;
  private serverStatsTimer: ReturnType<typeof setInterval> | null = null;
  private prevInboundReport: { timestamp: number; bytesReceived: number; packetsReceived: number; packetsLost: number } | null = null;
  private prevOutboundReport: { timestamp: number; bytesSent: number } | null = null;

  readonly status$ = new BehaviorSubject<AudioStatus>('off');
  readonly mode$ = new BehaviorSubject<AudioMode>(null);
  readonly isMuted$ = new BehaviorSubject<boolean>(false);
  readonly localLevel$ = new BehaviorSubject<number>(0);
  readonly remoteLevel$ = new BehaviorSubject<number>(0);
  readonly isConnected$ = new BehaviorSubject<boolean>(false);
  readonly inputGain$ = new BehaviorSubject<number>(100);
  readonly outputGain$ = new BehaviorSubject<number>(100);
  readonly webrtcStats$ = new BehaviorSubject<WebRTCStats | null>(null);
  readonly serverStats$ = new BehaviorSubject<ServerBufferStats | null>(null);

  constructor(private log: LogService, private zone: NgZone) {
    window.addEventListener('beforeunload', this.onBeforeUnload);
  }

  ngOnDestroy() {
    window.removeEventListener('beforeunload', this.onBeforeUnload);
    this.cleanup();
  }

  private onBeforeUnload = () => {
    if (this.activeMode === 'webrtc') {
      fetch('/audio/disconnect', { method: 'POST', keepalive: true });
    }
    this.cleanup();
  };

  private async setupMicAndContext() {
    this.localStream = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: true, noiseSuppression: true, sampleRate: SAMPLE_RATE },
    });
    this.log.addLog('Microphone access granted', 'success');
    this.audioContext = new AudioContext({ sampleRate: SAMPLE_RATE });

    this.inputGainNode = this.audioContext.createGain();
    this.outputGainNode = this.audioContext.createGain();
    this.inputGainNode.gain.value = this.inputGain$.value / 100;
    this.outputGainNode.gain.value = this.outputGain$.value / 100;

    this.weq8Runtime = new WEQ8Runtime(this.audioContext);

    this.localAnalyser = this.audioContext.createAnalyser();
    this.localAnalyser.fftSize = 256;

    // mic → inputGain → EQ → localAnalyser
    const src = this.audioContext.createMediaStreamSource(this.localStream);
    src.connect(this.inputGainNode);
    this.inputGainNode.connect(this.weq8Runtime.input);
    this.weq8Runtime.connect(this.localAnalyser);
  }

  setInputGain(percent: number) {
    this.inputGain$.next(percent);
    if (this.inputGainNode && this.audioContext) {
      this.inputGainNode.gain.setValueAtTime(percent / 100, this.audioContext.currentTime);
    }
  }

  setOutputGain(percent: number) {
    this.outputGain$.next(percent);
    if (this.outputGainNode && this.audioContext) {
      this.outputGainNode.gain.setValueAtTime(percent / 100, this.audioContext.currentTime);
    }
  }

  private startLevelMetering() {
    let lastUpdate = 0;
    const update = (timestamp: number) => {
      if (timestamp - lastUpdate < 66) {
        this.animFrameId = requestAnimationFrame(update);
        return;
      }
      lastUpdate = timestamp;
      if (this.localAnalyser) {
        const data = new Uint8Array(this.localAnalyser.frequencyBinCount);
        this.localAnalyser.getByteFrequencyData(data);
        this.localLevel$.next(Math.min(100, data.reduce((a, b) => a + b, 0) / data.length * 1.5));
      }
      if (this.remoteAnalyser) {
        const data = new Uint8Array(this.remoteAnalyser.frequencyBinCount);
        this.remoteAnalyser.getByteFrequencyData(data);
        this.remoteLevel$.next(Math.min(100, data.reduce((a, b) => a + b, 0) / data.length * 1.5));
      }
      this.animFrameId = requestAnimationFrame(update);
    };
    this.zone.runOutsideAngular(() => {
      this.animFrameId = requestAnimationFrame(update);
    });
  }

  // --- WebRTC ---
  async connectWebRTC() {
    if (this.isConnected$.value) return;
    try {
      this.status$.next('connecting');
      this.log.addLog('[Audio] Requesting microphone...', 'info');
      await this.setupMicAndContext();

      // Create processed stream: EQ output → MediaStreamDestination
      const dest = this.audioContext!.createMediaStreamDestination();
      this.weq8Runtime!.connect(dest);

      const cfgResp = await fetch('/audio/config');
      const config = await cfgResp.json();

      this.pc = new RTCPeerConnection({ iceServers: config.iceServers });
      dest.stream.getTracks().forEach(track => this.pc!.addTrack(track, dest.stream));

      this.pc.ontrack = (event) => {
        this.log.addLog('[Audio] Received remote track', 'success');
        const audioEl = document.getElementById('remoteAudio') as HTMLAudioElement;
        if (audioEl) { audioEl.srcObject = event.streams[0]; audioEl.volume = 0; }
        const src = this.audioContext!.createMediaStreamSource(event.streams[0]);
        this.remoteAnalyser = this.audioContext!.createAnalyser();
        this.remoteAnalyser.fftSize = 256;
        src.connect(this.outputGainNode!);
        this.outputGainNode!.connect(this.audioContext!.destination);
        this.outputGainNode!.connect(this.remoteAnalyser);
      };

      this.pc.oniceconnectionstatechange = () => {
        this.zone.run(() => {
          const state = this.pc?.iceConnectionState;
          this.log.addLog(`[Audio] ICE: ${state}`, 'info');
          if (state === 'connected') {
            this.status$.next('connected');
            this.isConnected$.next(true);
            this.log.addLog('[Audio] Bridge established!', 'success');
          } else if (state === 'failed' || state === 'disconnected') {
            this.status$.next('error');
          }
        });
      };

      const offer = await this.pc.createOffer();
      await this.pc.setLocalDescription(offer);

      await new Promise<void>(resolve => {
        if (this.pc!.iceGatheringState === 'complete') { resolve(); return; }
        const t = setTimeout(() => { this.log.addLog('[Audio] ICE gathering timed out', 'warn'); resolve(); }, 3000);
        this.pc!.onicegatheringstatechange = () => {
          if (this.pc!.iceGatheringState === 'complete') { clearTimeout(t); resolve(); }
        };
      });

      const resp = await fetch('/audio/offer', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(this.pc.localDescription),
      });
      if (!resp.ok) throw new Error(`Server: ${await resp.text()}`);
      await this.pc.setRemoteDescription(await resp.json());

      this.activeMode = 'webrtc';
      this.mode$.next('webrtc');
      this.isConnected$.next(true);
      this.startLevelMetering();
      this.startStatsPolling();
    } catch (err: any) {
      this.log.addLog(`[Audio] Error: ${err.message}`, 'error');
      this.status$.next('error');
      this.cleanup();
    }
  }

  // --- WebSocket + Opus ---
  async connectWS() {
    if (this.isConnected$.value) return;
    try {
      this.status$.next('connecting');
      this.log.addLog('[Audio-WS] Requesting microphone...', 'info');
      await this.setupMicAndContext();

      const captureCode = `
        class CaptureProcessor extends AudioWorkletProcessor {
          constructor() { super(); this._buffer = new Float32Array(0); this._frameSize = ${FRAME_SIZE}; }
          process(inputs) {
            const ch = inputs[0]?.[0];
            if (!ch) return true;
            const newBuf = new Float32Array(this._buffer.length + ch.length);
            newBuf.set(this._buffer); newBuf.set(ch, this._buffer.length);
            this._buffer = newBuf;
            while (this._buffer.length >= this._frameSize) {
              this.port.postMessage({ type: 'frame', data: this._buffer.slice(0, this._frameSize) });
              this._buffer = this._buffer.slice(this._frameSize);
            }
            return true;
          }
        }
        registerProcessor('capture-processor', CaptureProcessor);`;

      const playbackCode = `
        class PlaybackProcessor extends AudioWorkletProcessor {
          constructor() { super(); this._queue = []; this._offset = 0;
            this.port.onmessage = (e) => { if (e.data.type === 'audio') this._queue.push(e.data.samples); };
          }
          process(inputs, outputs) {
            const ch = outputs[0]?.[0];
            if (!ch) return true;
            let w = 0;
            while (w < ch.length && this._queue.length > 0) {
              const cur = this._queue[0], avail = cur.length - this._offset, need = ch.length - w, n = Math.min(avail, need);
              for (let i = 0; i < n; i++) ch[w + i] = cur[this._offset + i];
              w += n; this._offset += n;
              if (this._offset >= cur.length) { this._queue.shift(); this._offset = 0; }
            }
            for (let i = w; i < ch.length; i++) ch[i] = 0;
            return true;
          }
        }
        registerProcessor('playback-processor', PlaybackProcessor);`;

      await this.audioContext!.audioWorklet.addModule(URL.createObjectURL(new Blob([captureCode], { type: 'application/javascript' })));
      await this.audioContext!.audioWorklet.addModule(URL.createObjectURL(new Blob([playbackCode], { type: 'application/javascript' })));

      this.captureWorkletNode = new AudioWorkletNode(this.audioContext!, 'capture-processor');
      // EQ output → captureWorklet (EQ already connected to localAnalyser in setupMicAndContext)
      this.weq8Runtime!.connect(this.captureWorkletNode);

      this.playbackWorkletNode = new AudioWorkletNode(this.audioContext!, 'playback-processor', { outputChannelCount: [1] });
      this.remoteAnalyser = this.audioContext!.createAnalyser();
      this.remoteAnalyser.fftSize = 256;
      // playback → outputGain → destination + remoteAnalyser
      this.playbackWorkletNode.connect(this.outputGainNode!);
      this.outputGainNode!.connect(this.audioContext!.destination);
      this.outputGainNode!.connect(this.remoteAnalyser);

      let wsReady = false;
      this.wsEncoder = new AudioEncoder({
        output: (chunk) => {
          if (!wsReady || !this.ws || this.ws.readyState !== WebSocket.OPEN) return;
          const opusData = new Uint8Array(chunk.byteLength);
          chunk.copyTo(opusData);
          const frame = new Uint8Array(4 + opusData.length);
          new DataView(frame.buffer).setUint32(0, opusData.length, true);
          frame.set(opusData, 4);
          this.ws.send(frame.buffer);
        },
        error: (err) => this.log.addLog(`[Audio-WS] Enc error: ${err.message}`, 'error'),
      });
      this.wsEncoder.configure({
        codec: 'opus', sampleRate: SAMPLE_RATE, numberOfChannels: 1, bitrate: 64000,
        opus: { frameDuration: FRAME_DURATION_MS * 1000 } as any,
      });

      this.wsDecoder = new AudioDecoder({
        output: (audioData) => {
          const samples = new Float32Array(audioData.numberOfFrames);
          audioData.copyTo(samples, { planeIndex: 0 });
          this.playbackWorkletNode!.port.postMessage({ type: 'audio', samples });
          audioData.close();
        },
        error: (err) => this.log.addLog(`[Audio-WS] Dec error: ${err.message}`, 'error'),
      });
      this.wsDecoder.configure({ codec: 'opus', sampleRate: SAMPLE_RATE, numberOfChannels: 1 });

      let encoderTS = 0;
      this.captureWorkletNode.port.onmessage = (e) => {
        if (e.data.type === 'frame' && this.wsEncoder?.state === 'configured' && !this.isMuted$.value) {
          const ad = new AudioData({
            format: 'f32', sampleRate: SAMPLE_RATE,
            numberOfFrames: e.data.data.length, numberOfChannels: 1,
            timestamp: encoderTS, data: e.data.data,
          });
          encoderTS += (e.data.data.length / SAMPLE_RATE) * 1_000_000;
          this.wsEncoder!.encode(ad);
          ad.close();
        }
      };

      const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
      this.ws = new WebSocket(`${proto}//${location.host}/audio/ws`);
      this.ws.binaryType = 'arraybuffer';

      this.ws.onopen = () => {
        wsReady = true;
        this.zone.run(() => {
          this.status$.next('connected');
          this.isConnected$.next(true);
          this.log.addLog('[Audio-WS] Connected!', 'success');
          this.startLevelMetering();
        });
      };

      this.ws.onmessage = (event) => {
        if (!(event.data instanceof ArrayBuffer) || event.data.byteLength < 4) return;
        const view = new DataView(event.data);
        const len = view.getUint32(0, true);
        if (len <= 0 || 4 + len > event.data.byteLength) return;
        if (this.wsDecoder?.state === 'configured') {
          this.wsDecoder.decode(new EncodedAudioChunk({ type: 'key', timestamp: 0, data: new Uint8Array(event.data, 4, len) }));
        }
      };

      this.ws.onclose = () => {
        this.zone.run(() => {
          this.log.addLog('[Audio-WS] Closed', 'warn');
          if (this.activeMode === 'ws') { this.status$.next('off'); this.cleanup(); }
        });
      };

      this.ws.onerror = () => this.log.addLog('[Audio-WS] Error', 'error');
      this.activeMode = 'ws';
      this.mode$.next('ws');
    } catch (err: any) {
      this.log.addLog(`[Audio-WS] Error: ${err.message}`, 'error');
      this.status$.next('error');
      this.cleanup();
    }
  }

  async disconnect() {
    if (!this.isConnected$.value) return;
    this.log.addLog('[Audio] Disconnecting...', 'warn');
    if (this.activeMode === 'webrtc') {
      try { await fetch('/audio/disconnect', { method: 'POST' }); } catch {}
    }
    this.cleanup();
    this.status$.next('off');
    this.log.addLog('[Audio] Disconnected', 'info');
  }

  toggleMute() {
    if (!this.localStream) return;
    const next = !this.isMuted$.value;
    this.isMuted$.next(next);
    if (this.activeMode === 'webrtc') {
      this.localStream.getAudioTracks().forEach(t => { t.enabled = !next; });
    }
    this.log.addLog(next ? 'Microphone muted' : 'Microphone unmuted', next ? 'warn' : 'success');
  }

  private startStatsPolling() {
    this.stopStatsPolling();
    this.prevInboundReport = null;
    this.prevOutboundReport = null;

    this.statsTimer = setInterval(async () => {
      if (!this.pc) return;
      try {
        const stats = await this.pc.getStats();
        let rtt = 0;
        let jitter = 0;
        let packetsReceived = 0;
        let packetsSent = 0;
        let packetsLost = 0;
        let inboundBitrate = 0;
        let outboundBitrate = 0;

        stats.forEach((report: any) => {
          if (report.type === 'candidate-pair' && report.nominated) {
            rtt = (report.currentRoundTripTime ?? 0) * 1000;
          }
          if (report.type === 'inbound-rtp' && report.kind === 'audio') {
            jitter = (report.jitter ?? 0) * 1000;
            packetsReceived = report.packetsReceived ?? 0;
            packetsLost = report.packetsLost ?? 0;
            const now = report.timestamp;
            const bytes = report.bytesReceived ?? 0;
            if (this.prevInboundReport) {
              const dt = (now - this.prevInboundReport.timestamp) / 1000;
              if (dt > 0) {
                inboundBitrate = ((bytes - this.prevInboundReport.bytesReceived) * 8) / dt / 1000;
              }
            }
            this.prevInboundReport = { timestamp: now, bytesReceived: bytes, packetsReceived, packetsLost };
          }
          if (report.type === 'outbound-rtp' && report.kind === 'audio') {
            packetsSent = report.packetsSent ?? 0;
            const now = report.timestamp;
            const bytes = report.bytesSent ?? 0;
            if (this.prevOutboundReport) {
              const dt = (now - this.prevOutboundReport.timestamp) / 1000;
              if (dt > 0) {
                outboundBitrate = ((bytes - this.prevOutboundReport.bytesSent) * 8) / dt / 1000;
              }
            }
            this.prevOutboundReport = { timestamp: now, bytesSent: bytes };
          }
        });

        const totalExpected = packetsReceived + packetsLost;
        const lossRate = totalExpected > 0 ? (packetsLost / totalExpected) * 100 : 0;

        this.webrtcStats$.next({ rtt, jitter, packetsReceived, packetsSent, packetsLost, lossRate, inboundBitrate, outboundBitrate });
      } catch {}
    }, 2000);

    this.serverStatsTimer = setInterval(async () => {
      try {
        const resp = await fetch('/audio/stats');
        if (resp.ok) {
          this.serverStats$.next(await resp.json());
        }
      } catch {}
    }, 3000);
  }

  private stopStatsPolling() {
    if (this.statsTimer) { clearInterval(this.statsTimer); this.statsTimer = null; }
    if (this.serverStatsTimer) { clearInterval(this.serverStatsTimer); this.serverStatsTimer = null; }
    this.webrtcStats$.next(null);
    this.serverStats$.next(null);
    this.prevInboundReport = null;
    this.prevOutboundReport = null;
  }

  private cleanup() {
    if (this.animFrameId) { cancelAnimationFrame(this.animFrameId); this.animFrameId = null; }
    this.stopStatsPolling();
    if (this.pc) { this.pc.close(); this.pc = null; }
    if (this.ws) { this.ws.close(); this.ws = null; }
    try { if (this.wsEncoder?.state !== 'closed') this.wsEncoder?.close(); } catch {} this.wsEncoder = null;
    try { if (this.wsDecoder?.state !== 'closed') this.wsDecoder?.close(); } catch {} this.wsDecoder = null;
    this.captureWorkletNode = null;
    this.playbackWorkletNode = null;
    if (this.localStream) { this.localStream.getTracks().forEach(t => t.stop()); this.localStream = null; }
    if (this.audioContext) { this.audioContext.close(); this.audioContext = null; }
    this.localAnalyser = null;
    this.remoteAnalyser = null;
    this.inputGainNode = null;
    this.outputGainNode = null;
    this.weq8Runtime = null;
    this.isMuted$.next(false);
    this.activeMode = null;
    this.mode$.next(null);
    this.isConnected$.next(false);
    this.localLevel$.next(0);
    this.remoteLevel$.next(0);
    const audioEl = document.getElementById('remoteAudio') as HTMLAudioElement;
    if (audioEl) audioEl.srcObject = null;
  }
}
