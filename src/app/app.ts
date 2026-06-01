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

interface PanelEntry {
  id: string;
  component: Type<any>;
}

interface LayoutState {
  columns: 1 | 2;
  left: string[];
  right: string[];
}

const DEFAULT_PANELS: PanelEntry[] = [
  { id: 'functions', component: FunctionsComponent },
  { id: 'custom-buttons', component: CustomButtonsComponent },
  { id: 'recordings', component: RecordingsComponent },
  { id: 'levels', component: LevelsComponent },
  { id: 'audio-panel', component: AudioPanelComponent },
  { id: 'log-panel', component: LogPanelComponent },
];

const LAYOUT_KEY = 'panel-layout';
const OLD_ORDER_KEY = 'panel-order';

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
  leftPanels: PanelEntry[] = [];
  rightPanels: PanelEntry[] = [];

  @ViewChild('rightList') rightList?: CdkDropList;

  constructor(
    private rig: RigService,
    private dialog: MatDialog,
    public theme: ThemeService,
  ) {
    this.loadLayout();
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

  private loadLayout() {
    const panelMap = new Map(DEFAULT_PANELS.map(p => [p.id, p]));

    // Migrate from old format
    const oldOrder = localStorage.getItem(OLD_ORDER_KEY);
    if (oldOrder) {
      try {
        const ids: string[] = JSON.parse(oldOrder);
        this.leftPanels = this.resolveIds(ids, panelMap);
        this.rightPanels = [];
        this.columns = 1;
        localStorage.removeItem(OLD_ORDER_KEY);
        this.saveLayout();
        return;
      } catch { /* fall through */ }
    }

    try {
      const raw = localStorage.getItem(LAYOUT_KEY);
      if (raw) {
        const state: LayoutState = JSON.parse(raw);
        this.columns = state.columns === 2 ? 2 : 1;
        this.leftPanels = this.resolveIds(state.left, panelMap);
        this.rightPanels = this.resolveIds(state.right, panelMap);
        // Append any new panels not in either list
        for (const panel of panelMap.values()) {
          this.leftPanels.push(panel);
        }
        return;
      }
    } catch { /* fall through */ }

    this.leftPanels = [...DEFAULT_PANELS];
    this.rightPanels = [];
    this.columns = 1;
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
    const state: LayoutState = {
      columns: this.columns,
      left: this.leftPanels.map(p => p.id),
      right: this.rightPanels.map(p => p.id),
    };
    localStorage.setItem(LAYOUT_KEY, JSON.stringify(state));
  }
}
