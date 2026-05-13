import { Component, ChangeDetectionStrategy, CUSTOM_ELEMENTS_SCHEMA, ViewChild, ElementRef, AfterViewChecked, OnInit, OnDestroy, NgZone } from '@angular/core';
import { AsyncPipe, DecimalPipe } from '@angular/common';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { MatExpansionModule } from '@angular/material/expansion';
import { MatSliderModule } from '@angular/material/slider';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatSelectModule } from '@angular/material/select';
import { MatTooltipModule } from '@angular/material/tooltip';
import { AudioService } from '../../services/audio.service';
import { EqService } from '../../services/eq.service';
import { LogService } from '../../services/log.service';
import { Subscription } from 'rxjs';
import 'weq8/ui';

@Component({
  selector: 'app-audio-panel',
  standalone: true,
  imports: [AsyncPipe, DecimalPipe, MatButtonModule, MatIconModule, MatExpansionModule, MatSliderModule, MatFormFieldModule, MatSelectModule, MatTooltipModule],
  schemas: [CUSTOM_ELEMENTS_SCHEMA],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './audio-panel.html',
  styleUrl: './audio-panel.scss',
})
export class AudioPanelComponent implements OnInit, AfterViewChecked, OnDestroy {
  @ViewChild('eqUI') eqUI!: ElementRef;
  @ViewChild('inputMeter') inputMeter!: ElementRef<HTMLDivElement>;
  @ViewChild('outputMeter') outputMeter!: ElementRef<HTMLDivElement>;
  private eqBound = false;
  private levelSubs: Subscription[] = [];

  constructor(
    public audio: AudioService,
    public eq: EqService,
    private log: LogService,
    private zone: NgZone,
  ) {}

  ngOnInit() {
    this.eq.loadProfiles();
  }

  ngAfterViewChecked() {
    if (this.eqUI?.nativeElement && this.audio.weq8Runtime && !this.eqBound) {
      this.eqBound = true;
      const el = this.eqUI.nativeElement;
      el.updateComplete.then(() => {
        el.runtime = this.audio.weq8Runtime;
        this.loadLatestProfile();
      });
    }
    if (!this.audio.weq8Runtime) {
      this.eqBound = false;
    }

    if (this.inputMeter?.nativeElement && this.levelSubs.length === 0) {
      this.zone.runOutsideAngular(() => {
        this.levelSubs.push(
          this.audio.localLevel$.subscribe(v => {
            if (this.inputMeter?.nativeElement) this.inputMeter.nativeElement.style.width = v + '%';
          }),
          this.audio.remoteLevel$.subscribe(v => {
            if (this.outputMeter?.nativeElement) this.outputMeter.nativeElement.style.width = v + '%';
          }),
        );
      });
    }
  }

  ngOnDestroy() {
    this.levelSubs.forEach(s => s.unsubscribe());
  }

  private async loadLatestProfile() {
    const profiles = this.eq.profiles$.value;
    if (profiles.length > 0) {
      const latest = profiles[profiles.length - 1];
      await this.applyProfile(latest.id);
    }
  }

  async onProfileSelect(id: number | null) {
    this.eq.selectedId$.next(id);
    if (id !== null) {
      await this.applyProfile(id);
    }
  }

  private async applyProfile(id: number) {
    const runtime = this.audio.weq8Runtime;
    if (!runtime) return;
    try {
      const profile = await this.eq.getProfile(id);
      const filters = JSON.parse(profile.settings);
      filters.forEach((f: any, i: number) => {
        runtime.setFilterType(i, f.type);
        runtime.setFilterFrequency(i, f.frequency);
        runtime.setFilterQ(i, f.Q);
        runtime.setFilterGain(i, f.gain);
        runtime.toggleBypass(i, f.bypass);
      });
      this.eq.selectedId$.next(id);
      this.eqUI?.nativeElement?.requestUpdate?.();
      this.log.addLog(`[EQ] Loaded profile ${id}`, 'success');
    } catch {
      this.log.addLog(`[EQ] Failed to load profile ${id}`, 'error');
    }
  }

  async saveEq() {
    const runtime = this.audio.weq8Runtime;
    if (!runtime) {
      this.log.addLog('[EQ] No EQ runtime active', 'warn');
      return;
    }
    const settings = JSON.stringify(runtime.spec);
    const selectedId = this.eq.selectedId$.value;
    try {
      if (selectedId) {
        await this.eq.updateProfile(selectedId, settings);
        this.log.addLog(`[EQ] Updated profile ${selectedId}`, 'success');
      } else {
        const newId = await this.eq.addProfile(settings);
        this.eq.selectedId$.next(newId);
        this.log.addLog(`[EQ] Saved new profile ${newId}`, 'success');
      }
    } catch {
      this.log.addLog('[EQ] Failed to save profile', 'error');
    }
  }

  async deleteEq() {
    const selectedId = this.eq.selectedId$.value;
    if (!selectedId) return;
    try {
      await this.eq.deleteProfile(selectedId);
      this.log.addLog(`[EQ] Deleted profile ${selectedId}`, 'success');
    } catch {
      this.log.addLog('[EQ] Failed to delete profile', 'error');
    }
  }

  onInputGainChange(value: number) {
    this.audio.setInputGain(value);
  }

  onOutputGainChange(value: number) {
    this.audio.setOutputGain(value);
  }
}
