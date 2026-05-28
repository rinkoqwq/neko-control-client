import { Injectable } from '@angular/core';
import { BehaviorSubject } from 'rxjs';

export interface RecordingInfo {
  id: number;
  name: string;
  duration_ms: number;
  size: number;
  created_at: string;
  updated_at: string;
}

export interface PlaybackState {
  state: 'playing' | 'stopped';
  id: number;
  name: string;
}

@Injectable({ providedIn: 'root' })
export class RecordingService {
  static readonly MAX_DURATION_SEC = 20;

  readonly recordings$ = new BehaviorSubject<RecordingInfo[]>([]);
  readonly playbackState$ = new BehaviorSubject<PlaybackState>({ state: 'stopped', id: 0, name: '' });

  async loadRecordings(): Promise<void> {
    try {
      const res = await fetch('/api/recordings');
      if (res.ok) {
        const list: RecordingInfo[] = await res.json();
        this.recordings$.next(list);
      }
    } catch { /* ignore */ }
  }

  async upload(name: string, wavBlob: Blob): Promise<RecordingInfo> {
    const form = new FormData();
    form.append('name', name);
    form.append('file', wavBlob, `${name}.wav`);

    const res = await fetch('/api/recordings/upload', { method: 'POST', body: form });
    if (!res.ok) {
      const err = await res.json();
      throw new Error(err.error || 'Upload failed');
    }
    const info: RecordingInfo = await res.json();
    await this.loadRecordings();
    return info;
  }

  async play(id: number): Promise<void> {
    const res = await fetch('/api/recordings/play', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id }),
    });
    if (!res.ok) {
      const err = await res.json();
      throw new Error(err.error || 'Play failed');
    }
  }

  async stop(): Promise<void> {
    const res = await fetch('/api/recordings/stop', { method: 'POST' });
    if (!res.ok) {
      const err = await res.json();
      throw new Error(err.error || 'Stop failed');
    }
  }

  async deleteRecording(id: number): Promise<void> {
    const res = await fetch(`/api/recordings/${id}`, { method: 'DELETE' });
    if (!res.ok) {
      const err = await res.json();
      throw new Error(err.error || 'Delete failed');
    }
    await this.loadRecordings();
  }

  async rename(id: number, name: string): Promise<void> {
    const res = await fetch(`/api/recordings/${id}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name }),
    });
    if (!res.ok) {
      const err = await res.json();
      throw new Error(err.error || 'Rename failed');
    }
    await this.loadRecordings();
  }

  audioUrl(id: number): string {
    return `/api/recordings/${id}/audio`;
  }

  // --- Audio conversion utilities ---

  async audioFileToWAV(file: File): Promise<Blob> {
    const audioCtx = new AudioContext();
    try {
      const arrayBuf = await file.arrayBuffer();
      const decoded = await audioCtx.decodeAudioData(arrayBuf);
      if (decoded.duration > RecordingService.MAX_DURATION_SEC) {
        throw new Error(`Recording too long: ${decoded.duration.toFixed(1)}s (max ${RecordingService.MAX_DURATION_SEC}s)`);
      }
      const samples = decoded.getChannelData(0);
      const pcm = new Int16Array(samples.length);
      for (let i = 0; i < samples.length; i++) {
        pcm[i] = Math.max(-32768, Math.min(32767, samples[i] * 32768));
      }
      return this.encodeWAV(pcm, decoded.sampleRate);
    } finally {
      await audioCtx.close();
    }
  }

  async blobToWAV(blob: Blob): Promise<Blob> {
    const audioCtx = new AudioContext();
    try {
      const arrayBuf = await blob.arrayBuffer();
      const decoded = await audioCtx.decodeAudioData(arrayBuf);
      if (decoded.duration > RecordingService.MAX_DURATION_SEC) {
        throw new Error(`Recording too long: ${decoded.duration.toFixed(1)}s (max ${RecordingService.MAX_DURATION_SEC}s)`);
      }
      const samples = decoded.getChannelData(0);
      const pcm = new Int16Array(samples.length);
      for (let i = 0; i < samples.length; i++) {
        pcm[i] = Math.max(-32768, Math.min(32767, samples[i] * 32768));
      }
      return this.encodeWAV(pcm, decoded.sampleRate);
    } finally {
      await audioCtx.close();
    }
  }

  encodeWAV(pcm: Int16Array, sampleRate: number): Blob {
    const buffer = new ArrayBuffer(44 + pcm.length * 2);
    const view = new DataView(buffer);

    // RIFF header
    this.writeString(view, 0, 'RIFF');
    view.setUint32(4, 36 + pcm.length * 2, true);
    this.writeString(view, 8, 'WAVE');

    // fmt chunk
    this.writeString(view, 12, 'fmt ');
    view.setUint32(16, 16, true);          // chunk size
    view.setUint16(20, 1, true);           // PCM format
    view.setUint16(22, 1, true);           // mono
    view.setUint32(24, sampleRate, true);  // sample rate
    view.setUint32(28, sampleRate * 2, true); // byte rate
    view.setUint16(32, 2, true);           // block align
    view.setUint16(34, 16, true);          // bits per sample

    // data chunk
    this.writeString(view, 36, 'data');
    view.setUint32(40, pcm.length * 2, true);

    // PCM data
    const offset = 44;
    for (let i = 0; i < pcm.length; i++) {
      view.setInt16(offset + i * 2, pcm[i], true);
    }

    return new Blob([buffer], { type: 'audio/wav' });
  }

  private writeString(view: DataView, offset: number, str: string) {
    for (let i = 0; i < str.length; i++) {
      view.setUint8(offset + i, str.charCodeAt(i));
    }
  }
}
