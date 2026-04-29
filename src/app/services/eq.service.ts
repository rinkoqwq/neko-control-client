import { Injectable } from '@angular/core';
import { BehaviorSubject } from 'rxjs';

export interface EqProfile {
  id: number;
  settings: string;
  created_at: string;
  updated_at: string;
}

@Injectable({ providedIn: 'root' })
export class EqService {
  readonly profiles$ = new BehaviorSubject<EqProfile[]>([]);
  readonly selectedId$ = new BehaviorSubject<number | null>(null);

  async loadProfiles() {
    const res = await fetch('/api/eq/get');
    const profiles: EqProfile[] = await res.json();
    this.profiles$.next(profiles);
    return profiles;
  }

  async getProfile(id: number): Promise<EqProfile> {
    const res = await fetch(`/api/eq/get/${id}`);
    return res.json();
  }

  async addProfile(settings: string): Promise<number> {
    const res = await fetch('/api/eq/add', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ settings }),
    });
    const data = await res.json();
    await this.loadProfiles();
    return data.id;
  }

  async updateProfile(id: number, settings: string) {
    await fetch('/api/eq/set', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id, settings }),
    });
    await this.loadProfiles();
  }

  async deleteProfile(id: number) {
    await fetch('/api/eq/delete', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id }),
    });
    this.selectedId$.next(null);
    await this.loadProfiles();
  }
}
