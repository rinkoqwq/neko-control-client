import { Injectable } from '@angular/core';
import { BehaviorSubject } from 'rxjs';

export interface RigInfo {
  model: number;
  mfg_name: string;
  model_name: string;
  port_type?: string;
  has_net_auth?: boolean;
  supports_stream?: boolean;
  supports_spectrum?: boolean;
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

@Injectable({ providedIn: 'root' })
export class SettingsService {
  readonly rigs$ = new BehaviorSubject<RigInfo[]>([]);
  readonly audioDevices$ = new BehaviorSubject<AudioDevices>({ capture: [], playback: [] });
  readonly serialPorts$ = new BehaviorSubject<string[]>([]);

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
}
