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
import { MatTabsModule } from '@angular/material/tabs';
import { MatTooltipModule } from '@angular/material/tooltip';
import { SettingsService, RigInfo } from '../../services/settings.service';
import { RigService } from '../../services/rig.service';
import { RigProfileService, RigProfile } from '../../services/rig-profile.service';
import { AppSettingsService, AppSettings } from '../../services/app-settings.service';
import { LogService } from '../../services/log.service';

interface EditableButton {
  label: string;
  command: string;
}

const ALWAYS_READ_LEVELS = ['STRENGTH', 'SWR', 'ALC'];

@Component({
  selector: 'app-settings-panel',
  standalone: true,
  imports: [
    AsyncPipe, FormsModule,
    MatButtonModule, MatIconModule, MatDialogModule,
    MatFormFieldModule, MatSelectModule, MatInputModule,
    MatAutocompleteModule, MatCheckboxModule, MatTabsModule, MatTooltipModule,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './settings-panel.html',
  styleUrl: './settings-panel.scss',
})
export class SettingsPanelComponent implements OnInit {
  // Editor state
  selectedTab = 0;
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
  customButtons: EditableButton[] = [];
  saving = false;

  // App settings state
  appSettings: AppSettings = {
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
  };
  savingAppSettings = false;
  testingCloudlog = false;
  cloudlogTestResult: 'success' | 'error' | null = null;
  cloudlogTestMessage = '';
  cloudlogStations: { station_id: string; station_profile_name: string; station_callsign: string }[] = [];

  readonly sampleRates = [8000, 12000, 16000, 24000, 44100, 48000];
  readonly commonBaudRates = [4800, 9600, 19200, 38400, 57600, 115200];

  constructor(
    public settings: SettingsService,
    public rig: RigService,
    public profileService: RigProfileService,
    public appSettingsService: AppSettingsService,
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
      this.appSettingsService.load().then(s => this.appSettings = { ...s }),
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
    this.customButtons = [];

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
    this.rigModel = profile.data.rig_model;
    this.serialPort = profile.data.serial_port;
    this.baudRate = profile.data.baud_rate || 0;
    this.stopBits = profile.data.stop_bits || 0;
    this.captureDevice = profile.data.capture_device;
    this.playbackDevice = profile.data.playback_device;
    this.sampleRate = profile.data.sample_rate || 48000;
    this.updateRigSearch();

    const selFuncs = new Set(profile.data.funcs);
    const selLevels = new Set(profile.data.levels);
    this.profileFuncs = this.rig.allFuncCaps$.value.map(f => ({ name: f.name, checked: selFuncs.has(f.name) }));
    this.profileLevels = this.rig.allLevelCaps$.value
      .filter(l => !ALWAYS_READ_LEVELS.includes(l.name))
      .map(l => ({ name: l.name, checked: selLevels.has(l.name) }));
    this.customButtons = (profile.data.custom_buttons || []).map(b => ({ label: b.label, command: b.command }));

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
      data: {
        rig_model: this.rigModel,
        serial_port: this.serialPort,
        baud_rate: this.baudRate || 0,
        stop_bits: this.stopBits || 0,
        capture_device: this.captureDevice,
        playback_device: this.playbackDevice,
        sample_rate: this.sampleRate,
        funcs, levels,
        custom_buttons: this.customButtons.filter(b => b.label.trim() && b.command.trim()).map(b => ({
          label: b.label.trim(),
          command: b.command.trim(),
        })),
      },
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

  addButton() {
    this.customButtons.push({ label: '', command: '' });
  }

  removeButton(idx: number) {
    this.customButtons.splice(idx, 1);
  }

  // --- App settings ---

  async saveAppSettings() {
    this.savingAppSettings = true;
    this.cdr.markForCheck();
    try {
      await this.appSettingsService.save(this.appSettings);
      this.log.addLog('[Settings] Saved', 'success');
    } catch {
      this.log.addLog('[Settings] Save failed', 'error');
    }
    this.savingAppSettings = false;
    this.cdr.markForCheck();
  }

  // --- Cloudlog ---

  async testCloudlog() {
    this.testingCloudlog = true;
    this.cloudlogTestResult = null;
    this.cloudlogTestMessage = '';
    this.cdr.markForCheck();
    try {
      const res = await fetch('/api/cloudlog/test', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          url: this.appSettings.cloudlog_url,
          api_key: this.appSettings.cloudlog_api_key,
          station_id: this.appSettings.cloudlog_station_id,
        }),
      });
      const data = await res.json();
      if (res.ok) {
        this.cloudlogTestResult = 'success';
        this.cloudlogTestMessage = data.message || 'OK';
        this.log.addLog('[Cloudlog] Test passed', 'success');
        await this.fetchCloudlogStations();
      } else {
        this.cloudlogTestResult = 'error';
        this.cloudlogTestMessage = data.error || 'Failed';
        this.log.addLog('[Cloudlog] Test failed: ' + (data.error || 'unknown'), 'error');
      }
    } catch (e: any) {
      this.cloudlogTestResult = 'error';
      this.cloudlogTestMessage = e.message || 'Connection error';
      this.log.addLog('[Cloudlog] Test error: ' + e.message, 'error');
    }
    this.testingCloudlog = false;
    this.cdr.markForCheck();
  }

  async fetchCloudlogStations() {
    try {
      const res = await fetch('/api/cloudlog/stations', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          url: this.appSettings.cloudlog_url,
          api_key: this.appSettings.cloudlog_api_key,
        }),
      });
      if (res.ok) {
        this.cloudlogStations = await res.json();
      } else {
        this.cloudlogStations = [];
      }
    } catch {
      this.cloudlogStations = [];
    }
    this.cdr.markForCheck();
  }
}
