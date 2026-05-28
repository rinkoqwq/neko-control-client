import { Component, HostListener } from '@angular/core';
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

@Component({
  selector: 'app-root',
  standalone: true,
  imports: [
    MatToolbarModule,
    MatButtonModule,
    MatIconModule,
    MatMenuModule,
    StatusBarComponent,
    FrequencyComponent,
    FunctionsComponent,
    CustomButtonsComponent,
    RecordingsComponent,
    LevelsComponent,
    AudioPanelComponent,
    LogPanelComponent,
  ],
  templateUrl: './app.html',
  styleUrl: './app.scss',
})
export class App {
  constructor(
    private rig: RigService,
    private dialog: MatDialog,
    public theme: ThemeService,
  ) {}

  setTheme(t: ThemeOption) {
    this.theme.set(t);
  }

  openSettings() {
    this.dialog.open(SettingsPanelComponent, {
      width: '800px',
      maxWidth: '95vw',
    });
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
}
