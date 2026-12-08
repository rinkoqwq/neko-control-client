import { Injectable } from '@angular/core';
import { BehaviorSubject } from 'rxjs';

export interface CustomButton {
  label: string;
  command: string;
}

export interface ProfileData {
  rig_model: number;
  serial_port: string;
  baud_rate: number;
  stop_bits: number;
  net_username?: string;
  net_password?: string;
  net_control_port?: number;
  net_radio_index?: number;
  net_radio_name?: string;
  net_tx_enable?: boolean;
  net_auto_reconnect?: boolean;
  audio_source?: 'local' | 'rig' | '';
  capture_device: number;
  playback_device: number;
  sample_rate: number;
  spectrum_source?: string;
  spectrum_port?: string;
  spectrum_baud?: number;
  spectrum_span_hz?: number;
  funcs: string[];
  levels: string[];
  custom_buttons: CustomButton[];
}

export interface RigProfile {
  id: number;
  name: string;
  data: ProfileData;
  isActive: boolean;
  created_at: string;
  updated_at: string;
}

@Injectable({ providedIn: 'root' })
export class RigProfileService {
  readonly profiles$ = new BehaviorSubject<RigProfile[]>([]);

  async loadProfiles() {
    const res = await fetch('/api/rig-profiles');
    const profiles: RigProfile[] = await res.json();
    this.profiles$.next(profiles);
    return profiles;
  }

  async addProfile(p: Partial<RigProfile>): Promise<number> {
    const res = await fetch('/api/rig-profiles/add', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(p),
    });
    const data = await res.json();
    await this.loadProfiles();
    return data.id;
  }

  async updateProfile(p: Partial<RigProfile>) {
    await fetch('/api/rig-profiles/set', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(p),
    });
    await this.loadProfiles();
  }

  async deleteProfile(id: number) {
    await fetch('/api/rig-profiles/delete', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id }),
    });
    await this.loadProfiles();
  }

  async activate(id: number) {
    await fetch('/api/rig-profiles/activate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id }),
    });
    await this.loadProfiles();
  }
}
