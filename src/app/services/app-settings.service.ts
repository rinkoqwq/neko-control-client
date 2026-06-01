import { Injectable } from '@angular/core';
import { BehaviorSubject } from 'rxjs';

export interface PanelLayout {
  columns: 1 | 2;
  left: string[];
  right: string[];
}

export interface AppSettings {
  rigctld_enabled: boolean;
  rigctld_addr: string;
  stun_url: string;
  turn_url: string;
  turn_user: string;
  turn_pass: string;
  quick_poll_ms: number;
  slow_poll_ms: number;
  cloudlog_enabled: boolean;
  cloudlog_url: string;
  cloudlog_api_key: string;
  cloudlog_station_id: string;
  panel_layout?: PanelLayout;
}

@Injectable({ providedIn: 'root' })
export class AppSettingsService {
  readonly settings$ = new BehaviorSubject<AppSettings>({
    rigctld_enabled: true,
    rigctld_addr: ':4532',
    stun_url: 'stun:stun.cloudflare.com:3478',
    turn_url: '',
    turn_user: '',
    turn_pass: '',
    quick_poll_ms: 1000,
    slow_poll_ms: 5000,
    cloudlog_enabled: false,
    cloudlog_url: '',
    cloudlog_api_key: '',
    cloudlog_station_id: '',
  });

  async load() {
    const res = await fetch('/api/settings');
    const data: AppSettings = await res.json();
    this.settings$.next(data);
    return data;
  }

  async save(s: AppSettings) {
    await fetch('/api/settings', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(s),
    });
    this.settings$.next(s);
  }

  async savePanelLayout(layout: PanelLayout) {
    const current = this.settings$.value;
    const updated = { ...current, panel_layout: layout };
    await this.save(updated);
  }
}
