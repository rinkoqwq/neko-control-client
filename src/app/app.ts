import { Component, HostListener, OnDestroy, Type, ViewChild } from '@angular/core';
import { AsyncPipe, NgComponentOutlet } from '@angular/common';
import { Subscription } from 'rxjs';
import { CdkDropList, CdkDrag, CdkDragHandle, CdkDragDrop, moveItemInArray, transferArrayItem } from '@angular/cdk/drag-drop';
import { MatToolbarModule } from '@angular/material/toolbar';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { MatMenuModule } from '@angular/material/menu';
import { MatTooltipModule } from '@angular/material/tooltip';
import { MatDialog } from '@angular/material/dialog';
import { StatusBarComponent } from './components/status-bar/status-bar';
import { FrequencyComponent } from './components/frequency/frequency';
import { SpectrumPanelComponent } from './components/spectrum-panel/spectrum-panel';
import { FunctionsComponent } from './components/functions/functions';
import { CustomButtonsComponent } from './components/custom-buttons/custom-buttons';
import { RecordingsComponent } from './components/recordings/recordings';
import { LevelsComponent } from './components/levels/levels';
import { AudioPanelComponent } from './components/audio-panel/audio-panel';
import { SettingsPanelComponent } from './components/settings-panel/settings-panel';
import { LogPanelComponent } from './components/log-panel/log-panel';
import { RigService } from './services/rig.service';
import { AudioService } from './services/audio.service';
import { ThemeService, ThemeOption } from './services/theme.service';
import { AppSettingsService, PanelLayout } from './services/app-settings.service';

interface PanelEntry {
  id: string;
  component: Type<any>;
}

const DEFAULT_PANELS: PanelEntry[] = [
  { id: 'functions', component: FunctionsComponent },
  { id: 'custom-buttons', component: CustomButtonsComponent },
  { id: 'recordings', component: RecordingsComponent },
  { id: 'levels', component: LevelsComponent },
  { id: 'audio-panel', component: AudioPanelComponent },
  { id: 'log-panel', component: LogPanelComponent },
];

const SPECTRUM_VISIBLE_KEY = 'neko_spectrum_visible';
const TOOLBAR_HIDDEN_KEY = 'neko_toolbar_hidden';

@Component({
  selector: 'app-root',
  standalone: true,
  imports: [
    AsyncPipe,
    NgComponentOutlet,
    CdkDropList,
    CdkDrag,
    CdkDragHandle,
    MatToolbarModule,
    MatButtonModule,
    MatIconModule,
    MatMenuModule,
    MatTooltipModule,
    StatusBarComponent,
    FrequencyComponent,
    SpectrumPanelComponent,
  ],
  templateUrl: './app.html',
  styleUrl: './app.scss',
})
export class App implements OnDestroy {
  columns: 1 | 2 = 1;
  leftPanels: PanelEntry[] = [...DEFAULT_PANELS];
  rightPanels: PanelEntry[] = [];

  spectrumAvailable = false;
  spectrumEnabled = this.loadSpectrumEnabled();
  toolbarHidden = this.loadToolbarHidden();
  private theatreHidesToolbar = false;
  private autoSplitForSpectrum = false;
  private subs = new Subscription();

  @ViewChild('rightList') rightList?: CdkDropList;

  constructor(
    public rig: RigService,
    public audio: AudioService,
    private dialog: MatDialog,
    public theme: ThemeService,
    private appSettings: AppSettingsService,
  ) {
    this.subs.add(
      this.rig.spectrumAvailable$.subscribe(avail => {
        this.spectrumAvailable = avail;
        if (!avail) {
          this.theatreHidesToolbar = false;
        }
        this.syncColumnsForSpectrum();
      }),
    );

    this.appSettings.load().then(settings => {
      if (settings.panel_layout) {
        this.applyLayout(settings.panel_layout);
      }
      this.syncColumnsForSpectrum();
    });
  }

  ngOnDestroy() {
    this.subs.unsubscribe();
  }

  get showSpectrum(): boolean {
    return this.spectrumAvailable && this.spectrumEnabled;
  }

  get effectiveColumns(): 1 | 2 {
    return this.showSpectrum ? 2 : this.columns;
  }

  get effectiveToolbarHidden(): boolean {
    return this.toolbarHidden || this.theatreHidesToolbar;
  }

  get pullTabTooltip(): string {
    const rigSt = this.rig.status$.value || 'disconnected';
    const audSt = this.audio.status$.value === 'connected'
      ? (this.audio.mode$.value === 'webrtc' ? 'WebRTC' : 'WS')
      : (this.audio.status$.value || 'off');
    return `Show toolbar · Rig: ${rigSt} · Audio: ${audSt}`;
  }

  hideToolbar() {
    this.toolbarHidden = true;
    this.saveToolbarHidden(true);
  }

  showToolbar() {
    this.toolbarHidden = false;
    this.theatreHidesToolbar = false;
    this.saveToolbarHidden(false);
  }

  onSpectrumTheatreChange(active: boolean) {
    this.theatreHidesToolbar = active;
  }

  toggleSpectrum() {
    this.spectrumEnabled = !this.spectrumEnabled;
    if (!this.spectrumEnabled) {
      this.theatreHidesToolbar = false;
    }
    try {
      localStorage.setItem(SPECTRUM_VISIBLE_KEY, this.spectrumEnabled ? '1' : '0');
    } catch {
      // ignore
    }
    this.syncColumnsForSpectrum();
  }

  setTheme(t: ThemeOption) {
    this.theme.set(t);
  }

  openSettings() {
    this.dialog.open(SettingsPanelComponent, {
      width: '800px',
      maxWidth: '95vw',
    });
  }

  toggleColumns() {
    if (this.showSpectrum) return;
    if (this.columns === 1) {
      this.columns = 2;
      if (this.rightPanels.length === 0) {
        const mid = Math.ceil(this.leftPanels.length / 2);
        this.rightPanels = this.leftPanels.splice(mid);
      }
    } else {
      this.columns = 1;
      this.leftPanels = [...this.leftPanels, ...this.rightPanels];
      this.rightPanels = [];
    }
    this.saveLayout();
  }

  onDrop(event: CdkDragDrop<PanelEntry[]>) {
    if (event.previousContainer === event.container) {
      moveItemInArray(event.container.data, event.previousIndex, event.currentIndex);
    } else {
      transferArrayItem(event.previousContainer.data, event.container.data, event.previousIndex, event.currentIndex);
    }
    if (!this.autoSplitForSpectrum) {
      this.saveLayout();
    }
  }

  @HostListener('document:keydown', ['$event'])
  onKeydown(e: KeyboardEvent) {
    const tag = (e.target as HTMLElement).tagName.toLowerCase();
    if (['input', 'textarea', 'select'].includes(tag)) return;
    if ((e.target as HTMLElement).closest('mat-form-field')) return;

    if (e.key === 'PageUp') { e.preventDefault(); this.rig.adjustFreq(5000); }
    if (e.key === 'PageDown') { e.preventDefault(); this.rig.adjustFreq(-5000); }
    if (e.key === ' ') { e.preventDefault(); this.rig.togglePTT(); }
  }

  private syncColumnsForSpectrum() {
    if (this.showSpectrum) {
      if (this.columns === 1 && !this.autoSplitForSpectrum) {
        if (this.rightPanels.length === 0 && this.leftPanels.length > 1) {
          const mid = Math.ceil(this.leftPanels.length / 2);
          this.rightPanels = this.leftPanels.splice(mid);
        }
        this.autoSplitForSpectrum = true;
      }
    } else if (this.autoSplitForSpectrum) {
      if (this.columns === 1 && this.rightPanels.length > 0) {
        this.leftPanels = [...this.leftPanels, ...this.rightPanels];
        this.rightPanels = [];
      }
      this.autoSplitForSpectrum = false;
    }
  }

  private loadSpectrumEnabled(): boolean {
    try {
      const saved = localStorage.getItem(SPECTRUM_VISIBLE_KEY);
      return saved === null ? true : saved === '1';
    } catch {
      return true;
    }
  }

  private loadToolbarHidden(): boolean {
    try {
      return localStorage.getItem(TOOLBAR_HIDDEN_KEY) === '1';
    } catch {
      return false;
    }
  }

  private saveToolbarHidden(hidden: boolean) {
    try {
      localStorage.setItem(TOOLBAR_HIDDEN_KEY, hidden ? '1' : '0');
    } catch {
      // ignore
    }
  }

  private applyLayout(layout: PanelLayout) {
    const panelMap = new Map(DEFAULT_PANELS.map(p => [p.id, p]));
    this.columns = layout.columns === 2 ? 2 : 1;
    this.leftPanels = this.resolveIds(layout.left, panelMap);
    this.rightPanels = this.resolveIds(layout.right, panelMap);
    for (const panel of panelMap.values()) {
      this.leftPanels.push(panel);
    }
  }

  private resolveIds(ids: string[], remaining: Map<string, PanelEntry>): PanelEntry[] {
    const result: PanelEntry[] = [];
    for (const id of ids) {
      const panel = remaining.get(id);
      if (panel) {
        result.push(panel);
        remaining.delete(id);
      }
    }
    return result;
  }

  private saveLayout() {
    const layout: PanelLayout = {
      columns: this.columns,
      left: this.leftPanels.map(p => p.id),
      right: this.rightPanels.map(p => p.id),
    };
    this.appSettings.savePanelLayout(layout);
  }
}
