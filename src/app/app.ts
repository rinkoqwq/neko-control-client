import { Component, HostListener, Type } from '@angular/core';
import { NgComponentOutlet } from '@angular/common';
import { CdkDropList, CdkDrag, CdkDragHandle, CdkDragDrop, moveItemInArray } from '@angular/cdk/drag-drop';
import { MatToolbarModule } from '@angular/material/toolbar';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { MatMenuModule } from '@angular/material/menu';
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

const DEFAULT_PANELS: PanelEntry[] = [
  { id: 'functions', component: FunctionsComponent },
  { id: 'custom-buttons', component: CustomButtonsComponent },
  { id: 'recordings', component: RecordingsComponent },
  { id: 'levels', component: LevelsComponent },
  { id: 'audio-panel', component: AudioPanelComponent },
  { id: 'log-panel', component: LogPanelComponent },
];

const PANEL_ORDER_KEY = 'panel-order';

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
    StatusBarComponent,
    FrequencyComponent,
  ],
  templateUrl: './app.html',
  styleUrl: './app.scss',
})
export class App {
  panels: PanelEntry[] = [];

  constructor(
    private rig: RigService,
    private dialog: MatDialog,
    public theme: ThemeService,
  ) {
    this.panels = this.loadPanelOrder();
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

  onPanelDrop(event: CdkDragDrop<PanelEntry[]>) {
    moveItemInArray(this.panels, event.previousIndex, event.currentIndex);
    this.savePanelOrder();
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

  private loadPanelOrder(): PanelEntry[] {
    try {
      const saved = localStorage.getItem(PANEL_ORDER_KEY);
      if (saved) {
        const ids: string[] = JSON.parse(saved);
        const map = new Map(DEFAULT_PANELS.map(p => [p.id, p]));
        const ordered: PanelEntry[] = [];
        for (const id of ids) {
          const panel = map.get(id);
          if (panel) {
            ordered.push(panel);
            map.delete(id);
          }
        }
        // Append any panels not in saved order (new panels)
        for (const panel of map.values()) {
          ordered.push(panel);
        }
        return ordered;
      }
    } catch { /* ignore */ }
    return [...DEFAULT_PANELS];
  }

  private savePanelOrder() {
    const ids = this.panels.map(p => p.id);
    localStorage.setItem(PANEL_ORDER_KEY, JSON.stringify(ids));
  }
}
