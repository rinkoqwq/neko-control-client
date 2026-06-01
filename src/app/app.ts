import { Component, HostListener, Type, ViewChild } from '@angular/core';
import { NgComponentOutlet } from '@angular/common';
import { CdkDropList, CdkDrag, CdkDragHandle, CdkDragDrop, moveItemInArray, transferArrayItem } from '@angular/cdk/drag-drop';
import { MatToolbarModule } from '@angular/material/toolbar';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { MatMenuModule } from '@angular/material/menu';
import { MatTooltipModule } from '@angular/material/tooltip';
import { MatDialog } from '@angular/material/dialog';
import { StatusBarComponent } from './components/status-bar/status-bar';
import { FrequencyComponent } from './components/frequency/frequency';
import { FunctionsComponent } from './components/functions/functions';
import { CustomButtonsComponent } from './components/custom-buttons/custom-buttons';
import { RecordingsComponent } from './components/recordings/recordings';
import { LevelsComponent } from './components/levels/levels';
import { AudioPanelComponent } from './components/audio-panel/audio-panel';
import { SettingsPanelComponent } from './components/settings-panel/settings-panel';
import { LogPanelComponent } from './components/log-panel/log-panel';
import { RigService } from './services/rig.service';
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

@Component({
  selector: 'app-root',
  standalone: true,
  imports: [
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
  ],
  templateUrl: './app.html',
  styleUrl: './app.scss',
})
export class App {
  columns: 1 | 2 = 1;
  leftPanels: PanelEntry[] = [...DEFAULT_PANELS];
  rightPanels: PanelEntry[] = [];

  @ViewChild('rightList') rightList?: CdkDropList;

  constructor(
    private rig: RigService,
    private dialog: MatDialog,
    public theme: ThemeService,
    private appSettings: AppSettingsService,
  ) {
    this.appSettings.load().then(settings => {
      if (settings.panel_layout) {
        this.applyLayout(settings.panel_layout);
      }
    });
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
    this.saveLayout();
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
