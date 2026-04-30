import { Component, ChangeDetectionStrategy, OnInit, ChangeDetectorRef } from '@angular/core';
import { AsyncPipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatSelectModule } from '@angular/material/select';
import { MatInputModule } from '@angular/material/input';
import { MatAutocompleteModule } from '@angular/material/autocomplete';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { SettingsService, RigInfo } from '../../services/settings.service';
import { LogService } from '../../services/log.service';

@Component({
  selector: 'app-settings-panel',
  standalone: true,
  imports: [
    AsyncPipe, FormsModule,
    MatButtonModule, MatIconModule, MatDialogModule,
    MatFormFieldModule, MatSelectModule, MatInputModule,
    MatAutocompleteModule, MatProgressSpinnerModule,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './settings-panel.html',
  styleUrl: './settings-panel.scss',
})
export class SettingsPanelComponent implements OnInit {
  rigModel = 1;
  serialPort = '';
  captureDevice = -1;
  playbackDevice = -1;
  sampleRate = 48000;
  rigSearch: string | RigInfo = '';
  filteredRigs: RigInfo[] = [];
  readonly sampleRates = [8000, 12000, 16000, 24000, 44100, 48000];

  constructor(
    public settings: SettingsService,
    private log: LogService,
    private cdr: ChangeDetectorRef,
    private dialogRef: MatDialogRef<SettingsPanelComponent>,
  ) {}

  async ngOnInit() {
    await Promise.all([
      this.settings.loadRigs(),
      this.settings.loadAudioDevices(),
      this.settings.loadSerialPorts(),
      this.settings.loadSettings(),
    ]);

    const s = this.settings.settings$.value;
    this.rigModel = s.rig_model;
    this.serialPort = s.serial_port;
    this.captureDevice = s.capture_device;
    this.playbackDevice = s.playback_device;
    this.sampleRate = s.sample_rate || 48000;

    this.updateRigSearch();
    this.filterRigs();
    this.cdr.markForCheck();
  }

  private updateRigSearch() {
    const rig = this.settings.rigs$.value.find(r => r.model === this.rigModel);
    this.rigSearch = rig ? `${rig.mfg_name} ${rig.model_name} (${rig.model})` : String(this.rigModel);
  }

  filterRigs() {
    const raw = this.rigSearch;
    const q = (typeof raw === 'string' ? raw : `${raw.mfg_name} ${raw.model_name}`).toLowerCase();
    const all = this.settings.rigs$.value;
    if (!q) {
      this.filteredRigs = all.slice(0, 50);
      return;
    }
    this.filteredRigs = all.filter(r =>
      r.mfg_name.toLowerCase().includes(q) ||
      r.model_name.toLowerCase().includes(q) ||
      String(r.model).includes(q)
    ).slice(0, 50);
  }

  selectRig(rig: RigInfo) {
    this.rigModel = rig.model;
    this.rigSearch = `${rig.mfg_name} ${rig.model_name} (${rig.model})`;
  }

  displayRig(rig: RigInfo | string): string {
    if (!rig) return '';
    if (typeof rig === 'string') return rig;
    return `${rig.mfg_name} ${rig.model_name} (${rig.model})`;
  }

  async save() {
    const ok = await this.settings.saveSettings({
      rig_model: this.rigModel,
      serial_port: this.serialPort,
      capture_device: this.captureDevice,
      playback_device: this.playbackDevice,
      sample_rate: this.sampleRate,
    });
    if (ok) {
      this.log.addLog('[Settings] Saved & applied', 'success');
      this.dialogRef.close();
    } else {
      this.log.addLog('[Settings] Save failed', 'error');
    }
    this.cdr.markForCheck();
  }

  async refreshDevices() {
    await Promise.all([
      this.settings.loadAudioDevices(true),
      this.settings.loadSerialPorts(),
    ]);
    this.cdr.markForCheck();
  }
}
