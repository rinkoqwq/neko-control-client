import { Injectable } from '@angular/core';
import { BehaviorSubject } from 'rxjs';

export interface RigInfo {
  model: number;
  mfg_name: string;
  model_name: string;
}

export interface AudioDeviceInfo {
  index: number;
  name: string;
  is_default: boolean;
}

export interface AudioDevices {
  capture: AudioDeviceInfo[];
  playback: AudioDeviceInfo[];
}

export interface AppSettings {
  rig_model: number;
  serial_port: string;
  capture_device: number;
  playback_device: number;
  sample_rate: number;
}

@Injectable({ providedIn: 'root' })
export class SettingsService {
  readonly rigs$ = new BehaviorSubject<RigInfo[]>([]);
  readonly audioDevices$ = new BehaviorSubject<AudioDevices>({ capture: [], playback: [] });
  readonly serialPorts$ = new BehaviorSubject<string[]>([]);
  readonly settings$ = new BehaviorSubject<AppSettings>({ rig_model: 1, serial_port: '', capture_device: -1, playback_device: -1, sample_rate: 48000 });
  readonly saving$ = new BehaviorSubject<boolean>(false);

  async loadRigs() {
    const res = await fetch('/api/devices/rigs');
    this.rigs$.next(await res.json());
  }

  async loadAudioDevices(refresh = false) {
    const url = refresh ? '/api/devices/audio?refresh=true' : '/api/devices/audio';
    const res = await fetch(url);
    this.audioDevices$.next(await res.json());
  }

  async loadSerialPorts() {
    const res = await fetch('/api/devices/serial');
    this.serialPorts$.next(await res.json());
  }

  async loadSettings() {
    const res = await fetch('/api/settings');
    this.settings$.next(await res.json());
  }

  async saveSettings(settings: AppSettings): Promise<boolean> {
    this.saving$.next(true);
    try {
      const res = await fetch('/api/settings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(settings),
      });
      if (res.ok) {
        this.settings$.next(settings);
        return true;
      }
      return false;
    } finally {
      this.saving$.next(false);
    }
  }
}
