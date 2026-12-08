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
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { SettingsService, RigInfo } from '../../services/settings.service';
import { RigService } from '../../services/rig.service';
import { RigProfileService, RigProfile } from '../../services/rig-profile.service';
import { AppSettingsService, AppSettings } from '../../services/app-settings.service';
import { RecordingService, RecordingInfo } from '../../services/recording.service';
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
    MatAutocompleteModule, MatCheckboxModule, MatTabsModule, MatTooltipModule, MatProgressBarModule,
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
  netUsername = '';
  netPassword = '';
  netControlPort = 50001;
  netRadioName = '';
  netRadioIndex = 0;
  netTXEnable = true;
  netAutoReconnect = true;
  audioSource: 'local' | 'rig' = 'local';
  captureDevice = -1;
  playbackDevice = -1;
  sampleRate = 48000;
  spectrumSource = '';
  spectrumPort = '';
  spectrumBaud = 921600;
  spectrumSpanHz = 200000;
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

  tlsStatus: { enabled: boolean; self_signed: boolean; not_after?: string; local_url: string; lan_urls: string[] } | null = null;
  tlsCertFile: File | null = null;
  tlsKeyFile: File | null = null;
  tlsCertName = '';
  tlsKeyName = '';
  tlsImporting = false;
  tlsMessage = '';
  tlsMessageOk = false;

  // Recording state
  recordings: RecordingInfo[] = [];
  recordingName = '';
  isRecording = false;
  recordingProgress = 0;
  recordingElapsedMs = 0;
  uploadingRecording = false;
  pendingWavBlob: Blob | null = null; // WAV ready to be named and uploaded
  recordingError = '';
  private mediaRecorder: MediaRecorder | null = null;
  private recordedChunks: Blob[] = [];
  private recordingTimer: any = null;
  private recordingStartTime = 0;
  private recordingAnimFrame: number | null = null;
  private previewAudio: HTMLAudioElement | null = null;
  previewingId: number | null = null;
  isDragOver = false;
  renamingId: number | null = null;
  renamingName = '';

  readonly sampleRates = [8000, 12000, 16000, 24000, 44100, 48000];
  readonly rigSampleRates = [8000, 12000, 16000, 24000, 48000];
  readonly commonBaudRates = [4800, 9600, 19200, 38400, 57600, 115200];
  readonly spectrumBaudRates = [115200, 230400, 460800, 921600];
  readonly spectrumSpanOptions = [1000, 2000, 5000, 10000, 20000, 50000, 100000, 200000, 500000, 1000000];

  constructor(
    public settings: SettingsService,
    public rig: RigService,
    public profileService: RigProfileService,
    public appSettingsService: AppSettingsService,
    public recordingService: RecordingService,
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
      this.recordingService.loadRecordings(),
      this.loadTls(),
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
    this.netUsername = '';
    this.netPassword = '';
    this.netControlPort = 50001;
    this.netRadioName = '';
    this.netRadioIndex = 0;
    this.netTXEnable = true;
    this.netAutoReconnect = true;
    this.audioSource = 'local';
    this.captureDevice = -1;
    this.playbackDevice = -1;
    this.sampleRate = 48000;
    this.spectrumSource = '';
    this.spectrumPort = '';
    this.spectrumBaud = 921600;
    this.spectrumSpanHz = 200000;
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
    this.netUsername = profile.data.net_username || '';
    this.netPassword = profile.data.net_password || '';
    this.netControlPort = profile.data.net_control_port || 50001;
    this.netRadioName = profile.data.net_radio_name || '';
    this.netRadioIndex = profile.data.net_radio_index ?? 0;
    this.netTXEnable = profile.data.net_tx_enable ?? true;
    this.netAutoReconnect = profile.data.net_auto_reconnect ?? true;
    this.captureDevice = profile.data.capture_device;
    this.playbackDevice = profile.data.playback_device;
    this.sampleRate = profile.data.sample_rate || 48000;
    this.spectrumSource = profile.data.spectrum_source || '';
    this.spectrumPort = profile.data.spectrum_port || '';
    this.spectrumBaud = profile.data.spectrum_baud || 921600;
    this.spectrumSpanHz = profile.data.spectrum_span_hz || 200000;
    this.updateRigSearch();

    if (profile.data.audio_source === 'rig' || profile.data.audio_source === 'local') {
      this.audioSource = profile.data.audio_source;
    } else {
      this.audioSource = this.rigSupportsStream ? 'rig' : 'local';
    }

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
    const effectiveAudioSource: 'local' | 'rig' = this.rigSupportsStream ? this.audioSource : 'local';
    const data: Partial<RigProfile> = {
      name: profileName,
      data: {
        rig_model: this.rigModel,
        serial_port: this.serialPort.trim(),
        baud_rate: this.isSerialRig ? (this.baudRate || 0) : 0,
        stop_bits: this.isSerialRig ? (this.stopBits || 0) : 0,
        ...(this.isNetAuthRig ? {
          net_username: this.netUsername,
          net_password: this.netPassword,
          net_control_port: this.netControlPort || 50001,
          net_radio_index: this.netRadioIndex,
          net_radio_name: this.netRadioName.trim(),
          net_tx_enable: this.netTXEnable,
          net_auto_reconnect: this.netAutoReconnect,
        } : {}),
        audio_source: effectiveAudioSource,
        capture_device: this.captureDevice,
        playback_device: this.playbackDevice,
        sample_rate: this.sampleRate,
        spectrum_source: this.spectrumSource || '',
        ...(this.spectrumSource === 'yaesu-esp32' ? {
          spectrum_port: this.spectrumPort.trim(),
          spectrum_baud: this.spectrumBaud || 921600,
          spectrum_span_hz: this.spectrumSpanHz || 200000,
        } : {}),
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
    if (rig.supports_stream) {
      this.audioSource = 'rig';
      if (!this.rigSampleRates.includes(this.sampleRate)) {
        this.sampleRate = 48000;
      }
    } else {
      this.audioSource = 'local';
    }
    if (rig.has_net_auth && !this.netControlPort) {
      this.netControlPort = 50001;
    }
  }

  get selectedRigInfo(): RigInfo | undefined {
    return this.settings.rigs$.value.find(r => r.model === this.rigModel);
  }

  get isNetAuthRig(): boolean {
    return Boolean(this.selectedRigInfo?.has_net_auth);
  }

  get isNetworkRig(): boolean {
    return this.isNetAuthRig || this.selectedRigInfo?.port_type === 'network';
  }

  get isSerialRig(): boolean {
    const pt = this.selectedRigInfo?.port_type;
    return !pt || pt === 'serial';
  }

  get rigSupportsStream(): boolean {
    return Boolean(this.selectedRigInfo?.supports_stream);
  }

  get useRigAudio(): boolean {
    return this.rigSupportsStream && this.audioSource === 'rig';
  }

  get availableSampleRates(): number[] {
    return this.useRigAudio ? this.rigSampleRates : this.sampleRates;
  }

  onAudioSourceChange(source: 'local' | 'rig') {
    this.audioSource = source;
    if (source === 'rig' && !this.rigSampleRates.includes(this.sampleRate)) {
      this.sampleRate = 48000;
    }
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

  // --- Remote access ---

  async loadTls() {
    try {
      const res = await fetch('/api/tls/status');
      this.tlsStatus = await res.json();
    } catch {
      this.tlsMessage = 'Could not load remote access info';
      this.tlsMessageOk = false;
    }
  }

  async copyText(value: string) {
    try {
      await navigator.clipboard.writeText(value);
      this.tlsMessage = 'Copied';
      this.tlsMessageOk = true;
    } catch {
      this.tlsMessage = 'Copy failed';
      this.tlsMessageOk = false;
    }
    this.cdr.markForCheck();
  }

  onTlsFile(kind: 'cert' | 'key', event: Event) {
    const file = (event.target as HTMLInputElement).files?.[0] ?? null;
    if (kind === 'cert') {
      this.tlsCertFile = file;
      this.tlsCertName = file?.name ?? '';
    } else {
      this.tlsKeyFile = file;
      this.tlsKeyName = file?.name ?? '';
    }
  }

  async importTls() {
    if (!this.tlsCertFile || !this.tlsKeyFile) return;
    this.tlsImporting = true;
    this.tlsMessage = '';
    this.cdr.markForCheck();
    try {
      const body = new FormData();
      body.append('cert', this.tlsCertFile);
      body.append('key', this.tlsKeyFile);
      const res = await fetch('/api/tls/import', { method: 'POST', body });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Import failed');
      this.tlsStatus = data;
      this.tlsMessage = 'Certificate imported';
      this.tlsMessageOk = true;
    } catch (err: any) {
      this.tlsMessage = err.message || 'Import failed';
      this.tlsMessageOk = false;
    }
    this.tlsImporting = false;
    this.cdr.markForCheck();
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

  // --- Recording management ---

  onDragOver(event: DragEvent) {
    event.preventDefault();
    event.stopPropagation();
    this.isDragOver = true;
    this.cdr.markForCheck();
  }

  onDragLeave(event: DragEvent) {
    event.preventDefault();
    event.stopPropagation();
    this.isDragOver = false;
    this.cdr.markForCheck();
  }

  onDrop(event: DragEvent) {
    event.preventDefault();
    event.stopPropagation();
    this.isDragOver = false;
    this.cdr.markForCheck();

    const file = event.dataTransfer?.files?.[0];
    if (!file || !file.type.startsWith('audio/')) {
      this.recordingError = 'Please drop an audio file';
      this.cdr.markForCheck();
      return;
    }
    this.handleFile(file);
  }

  async uploadRecordingFile(event: Event) {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;
    this.handleFile(file);
  }

  private async handleFile(file: File) {
    if (this.uploadingRecording || this.pendingWavBlob || this.isRecording) return;

    this.recordingError = '';
    this.uploadingRecording = true;
    this.cdr.markForCheck();

    try {
      const wavBlob = await this.recordingService.audioFileToWAV(file);
      // Show naming UI with filename as default
      this.pendingWavBlob = wavBlob;
      this.recordingName = file.name.replace(/\.[^.]+$/, '');
    } catch (e: any) {
      this.recordingError = e.message;
      this.log.addLog(`[Recording] Convert failed: ${e.message}`, 'error');
    }

    this.uploadingRecording = false;
    this.cdr.markForCheck();
  }

  async startRecording() {
    this.recordingError = '';
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      this.recordedChunks = [];
      this.mediaRecorder = new MediaRecorder(stream);

      this.mediaRecorder.ondataavailable = (e) => {
        if (e.data.size > 0) this.recordedChunks.push(e.data);
      };

      this.mediaRecorder.onstop = async () => {
        stream.getTracks().forEach(t => t.stop());
        const blob = new Blob(this.recordedChunks, { type: 'audio/webm' });

        this.uploadingRecording = true;
        this.cdr.markForCheck();

        try {
          const wavBlob = await this.recordingService.blobToWAV(blob);
          // Show naming UI
          this.pendingWavBlob = wavBlob;
          this.recordingName = '';
        } catch (e: any) {
          this.log.addLog(`[Recording] Convert failed: ${e.message}`, 'error');
        }

        this.uploadingRecording = false;
        this.cdr.markForCheck();
      };

      this.mediaRecorder.start();
      this.isRecording = true;
      this.recordingProgress = 0;
      this.recordingStartTime = performance.now();
      this.startRecordingProgress();
      this.recordingTimer = setTimeout(() => this.stopRecording(), RecordingService.MAX_DURATION_SEC * 1000);
      this.cdr.markForCheck();
    } catch (e: any) {
      this.log.addLog(`[Recording] Mic access denied: ${e.message}`, 'error');
    }
  }

  stopRecording() {
    if (this.recordingTimer) {
      clearTimeout(this.recordingTimer);
      this.recordingTimer = null;
    }
    this.stopRecordingProgress();
    if (this.mediaRecorder && this.mediaRecorder.state !== 'inactive') {
      this.mediaRecorder.stop();
    }
    this.isRecording = false;
    this.cdr.markForCheck();
  }

  async confirmUpload() {
    if (!this.pendingWavBlob) return;
    const name = this.recordingName.trim() || `recording_${Date.now()}`;
    this.uploadingRecording = true;
    this.cdr.markForCheck();

    try {
      await this.recordingService.upload(name, this.pendingWavBlob);
      this.log.addLog(`[Recording] Saved "${name}"`, 'success');
    } catch (e: any) {
      this.log.addLog(`[Recording] Upload failed: ${e.message}`, 'error');
    }

    this.pendingWavBlob = null;
    this.recordingName = '';
    this.uploadingRecording = false;
    this.cdr.markForCheck();
  }

  cancelUpload() {
    this.pendingWavBlob = null;
    this.recordingName = '';
    this.cdr.markForCheck();
  }

  private startRecordingProgress() {
    const maxMs = RecordingService.MAX_DURATION_SEC * 1000;
    const tick = () => {
      const elapsed = performance.now() - this.recordingStartTime;
      this.recordingElapsedMs = Math.min(elapsed, maxMs);
      this.recordingProgress = Math.min(100, (elapsed / maxMs) * 100);
      this.cdr.markForCheck();
      if (this.isRecording && this.recordingProgress < 100) {
        this.recordingAnimFrame = requestAnimationFrame(tick);
      }
    };
    this.recordingAnimFrame = requestAnimationFrame(tick);
  }

  private stopRecordingProgress() {
    if (this.recordingAnimFrame !== null) {
      cancelAnimationFrame(this.recordingAnimFrame);
      this.recordingAnimFrame = null;
    }
    this.recordingProgress = 0;
    this.recordingElapsedMs = 0;
  }

  async deleteRecording(id: number) {
    try {
      await this.recordingService.deleteRecording(id);
      this.log.addLog('[Recording] Deleted', 'success');
      this.cdr.markForCheck();
    } catch (e: any) {
      this.log.addLog(`[Recording] Delete failed: ${e.message}`, 'error');
    }
  }

  previewRecording(id: number) {
    if (this.previewingId === id && this.previewAudio) {
      this.previewAudio.pause();
      this.previewAudio = null;
      this.previewingId = null;
      this.cdr.markForCheck();
      return;
    }

    if (this.previewAudio) {
      this.previewAudio.pause();
    }

    this.previewAudio = new Audio(this.recordingService.audioUrl(id));
    this.previewingId = id;
    this.previewAudio.onended = () => {
      this.previewingId = null;
      this.cdr.markForCheck();
    };
    this.previewAudio.play();
    this.cdr.markForCheck();
  }

  startRename(rec: RecordingInfo) {
    this.renamingId = rec.id;
    this.renamingName = rec.name;
  }

  cancelRename() {
    this.renamingId = null;
    this.renamingName = '';
    this.cdr.markForCheck();
  }

  async confirmRename() {
    if (!this.renamingId || !this.renamingName.trim()) return;
    try {
      await this.recordingService.rename(this.renamingId, this.renamingName.trim());
      this.log.addLog('[Recording] Renamed', 'success');
    } catch (e: any) {
      this.log.addLog(`[Recording] Rename failed: ${e.message}`, 'error');
    }
    this.renamingId = null;
    this.renamingName = '';
    this.cdr.markForCheck();
  }

  formatDuration(ms: number): string {
    const s = ms / 1000;
    return s >= 60 ? `${Math.floor(s / 60)}m ${(s % 60).toFixed(0)}s` : `${s.toFixed(1)}s`;
  }

  formatTime(ms: number): string {
    const totalSec = Math.floor(ms / 1000);
    const min = Math.floor(totalSec / 60);
    const sec = totalSec % 60;
    return `${min}:${sec.toString().padStart(2, '0')}`;
  }
}
