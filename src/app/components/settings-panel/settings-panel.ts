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
import { MatCheckboxModule } from '@angular/material/checkbox';
import { MatTooltipModule } from '@angular/material/tooltip';
import { SettingsService, RigInfo } from '../../services/settings.service';
import { RigService } from '../../services/rig.service';
import { RigProfileService, RigProfile } from '../../services/rig-profile.service';
import { LogService } from '../../services/log.service';

const ALWAYS_READ_LEVELS = ['STRENGTH', 'SWR', 'ALC'];

@Component({
  selector: 'app-settings-panel',
  standalone: true,
  imports: [
    AsyncPipe, FormsModule,
    MatButtonModule, MatIconModule, MatDialogModule,
    MatFormFieldModule, MatSelectModule, MatInputModule,
    MatAutocompleteModule, MatCheckboxModule, MatTooltipModule,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './settings-panel.html',
  styleUrl: './settings-panel.scss',
})
export class SettingsPanelComponent implements OnInit {
  // Editor state
  editing = false;
  editingId: number | null = null;
  name = '';
  rigModel = 1;
  serialPort = '';
  baudRate = 0;
  stopBits = 0;
  captureDevice = -1;
  playbackDevice = -1;
  sampleRate = 48000;
  rigSearch: string | RigInfo = '';
  filteredRigs: RigInfo[] = [];
  profileFuncs: { name: string; checked: boolean }[] = [];
  profileLevels: { name: string; checked: boolean }[] = [];
  saving = false;

  readonly sampleRates = [8000, 12000, 16000, 24000, 44100, 48000];
  readonly commonBaudRates = [4800, 9600, 19200, 38400, 57600, 115200];

  constructor(
    public settings: SettingsService,
    public rig: RigService,
    public profileService: RigProfileService,
    private log: LogService,
    private cdr: ChangeDetectorRef,
    private dialogRef: MatDialogRef<SettingsPanelComponent>,
  ) {}

  async ngOnInit() {
    await Promise.all([
      this.settings.loadRigs(),
      this.settings.loadAudioDevices(),
      this.settings.loadSerialPorts(),
      this.profileService.loadProfiles(),
    ]);

    // Auto-expand current active profile
    const activeId = this.rig.activeProfileId$.value;
    if (activeId) {
      this.openEdit();
    }

    this.cdr.markForCheck();
  }

  // --- Profile selection ---

  async onProfileSelect(id: number) {
    try {
      await this.profileService.activate(id);
      this.log.addLog(id > 0 ? `[Profile] Activated profile ${id}` : '[Profile] Deactivated', 'success');
      if (id > 0) {
        this.openEdit();
      } else {
        this.editing = false;
      }
      this.cdr.markForCheck();
    } catch {
      this.log.addLog('[Profile] Failed to activate', 'error');
    }
  }

  // --- Inline editor ---

  openNew() {
    this.editingId = null;
    this.name = '';
    this.rigModel = 1;
    this.serialPort = '';
    this.baudRate = 0;
    this.stopBits = 0;
    this.captureDevice = -1;
    this.playbackDevice = -1;
    this.sampleRate = 48000;
    this.rigSearch = '';

    const allFuncs = this.rig.allFuncCaps$.value;
    const allLevels = this.rig.allLevelCaps$.value;
    this.profileFuncs = allFuncs.map(f => ({ name: f.name, checked: true }));
    this.profileLevels = allLevels
      .filter(l => !ALWAYS_READ_LEVELS.includes(l.name))
      .map(l => ({ name: l.name, checked: true }));

    this.editing = true;
    this.filterRigs();
    this.cdr.markForCheck();
  }

  openEdit() {
    const activeId = this.rig.activeProfileId$.value;
    if (!activeId) return;
    const profile = this.profileService.profiles$.value.find(p => p.id === activeId);
    if (!profile) return;

    this.editingId = activeId;
    this.name = profile.name;
    this.rigModel = profile.rig_model;
    this.serialPort = profile.serial_port;
    this.baudRate = profile.baud_rate || 0;
    this.stopBits = profile.stop_bits || 0;
    this.captureDevice = profile.capture_device;
    this.playbackDevice = profile.playback_device;
    this.sampleRate = profile.sample_rate || 48000;
    this.updateRigSearch();

    const selFuncs = new Set(profile.funcs);
    const selLevels = new Set(profile.levels);
    this.profileFuncs = this.rig.allFuncCaps$.value.map(f => ({ name: f.name, checked: selFuncs.has(f.name) }));
    this.profileLevels = this.rig.allLevelCaps$.value
      .filter(l => !ALWAYS_READ_LEVELS.includes(l.name))
      .map(l => ({ name: l.name, checked: selLevels.has(l.name) }));

    this.editing = true;
    this.filterRigs();
    this.cdr.markForCheck();
  }

  cancelEdit() {
    this.editing = false;
    this.cdr.markForCheck();
  }

  async saveProfile() {
    const profileName = this.name.trim() || 'Untitled';
    const funcs = this.profileFuncs.filter(f => f.checked).map(f => f.name);
    const levels = this.profileLevels.filter(l => l.checked).map(l => l.name);
    const data: Partial<RigProfile> = {
      name: profileName,
      rig_model: this.rigModel,
      serial_port: this.serialPort,
      baud_rate: this.baudRate || 0,
      stop_bits: this.stopBits || 0,
      capture_device: this.captureDevice,
      playback_device: this.playbackDevice,
      sample_rate: this.sampleRate,
      funcs, levels,
    };

    this.saving = true;
    this.cdr.markForCheck();
    try {
      if (this.editingId) {
        data.id = this.editingId;
        await this.profileService.updateProfile(data);
        this.log.addLog(`[Profile] Updated "${profileName}"`, 'success');
      } else {
        const id = await this.profileService.addProfile(data);
        await this.profileService.activate(id);
        this.log.addLog(`[Profile] Created "${profileName}"`, 'success');
      }
      this.editing = false;
    } catch {
      this.log.addLog('[Profile] Save failed', 'error');
    }
    this.saving = false;
    this.cdr.markForCheck();
  }

  async deleteProfile() {
    const activeId = this.rig.activeProfileId$.value;
    if (!activeId) return;
    try {
      await this.profileService.deleteProfile(activeId);
      this.editing = false;
      this.log.addLog('[Profile] Deleted', 'success');
      this.cdr.markForCheck();
    } catch {
      this.log.addLog('[Profile] Failed to delete', 'error');
    }
  }

  // --- Rig autocomplete ---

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

  async refreshDevices() {
    await Promise.all([
      this.settings.loadAudioDevices(true),
      this.settings.loadSerialPorts(),
    ]);
    this.cdr.markForCheck();
  }

  // --- Checkbox helpers ---

  toggleAllFuncs(checked: boolean) { this.profileFuncs.forEach(f => f.checked = checked); }
  toggleAllLevels(checked: boolean) { this.profileLevels.forEach(l => l.checked = checked); }
  get allFuncsChecked() { return this.profileFuncs.length > 0 && this.profileFuncs.every(f => f.checked); }
  get someFuncsChecked() { return this.profileFuncs.some(f => f.checked) && !this.allFuncsChecked; }
  get allLevelsChecked() { return this.profileLevels.length > 0 && this.profileLevels.every(l => l.checked); }
  get someLevelsChecked() { return this.profileLevels.some(l => l.checked) && !this.allLevelsChecked; }

  get baudRateDisplay(): string { return this.baudRate ? String(this.baudRate) : ''; }
  set baudRateDisplay(v: string) { this.baudRate = parseInt(v, 10) || 0; }
}
