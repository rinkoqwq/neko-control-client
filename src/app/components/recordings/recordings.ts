import { Component, ChangeDetectionStrategy, ChangeDetectorRef, OnDestroy } from '@angular/core';
import { AsyncPipe } from '@angular/common';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { MatExpansionModule } from '@angular/material/expansion';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { MatTooltipModule } from '@angular/material/tooltip';
import { MatDialog } from '@angular/material/dialog';
import { RecordingService, RecordingInfo } from '../../services/recording.service';
import { SettingsPanelComponent } from '../settings-panel/settings-panel';
import { LogService } from '../../services/log.service';

const RECORDINGS_TAB_INDEX = 3;

@Component({
  selector: 'app-recordings',
  standalone: true,
  imports: [AsyncPipe, MatButtonModule, MatIconModule, MatExpansionModule, MatProgressBarModule, MatTooltipModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './recordings.html',
  styleUrl: './recordings.scss',
})
export class RecordingsComponent implements OnDestroy {
  playing = false;
  playingId = 0;
  playingName = '';
  progress = 0; // 0–100
  elapsedMs = 0;

  private playStartTime = 0;
  playDurationMs = 0;
  private animFrameId: number | null = null;

  constructor(
    public recordingService: RecordingService,
    private log: LogService,
    private dialog: MatDialog,
    private cdr: ChangeDetectorRef,
  ) {
    this.recordingService.loadRecordings();
    this.recordingService.playbackState$.subscribe(state => {
      this.playing = state.state === 'playing';
      this.playingId = state.id;
      this.playingName = state.name;

      if (this.playing) {
        this.startProgressTimer(state.id);
      } else {
        this.stopProgressTimer();
        this.progress = 0;
        this.elapsedMs = 0;
      }

      this.cdr.markForCheck();
    });
  }

  ngOnDestroy() {
    this.stopProgressTimer();
  }

  async onPlay(rec: RecordingInfo) {
    try {
      await this.recordingService.play(rec.id);
    } catch (e: any) {
      this.log.addLog(`[Recording] Play failed: ${e.message}`, 'error');
    }
  }

  async onStop() {
    try {
      await this.recordingService.stop();
    } catch (e: any) {
      this.log.addLog(`[Recording] Stop failed: ${e.message}`, 'error');
    }
  }

  openSettings() {
    const ref = this.dialog.open(SettingsPanelComponent, {
      width: '800px',
      maxWidth: '95vw',
    });
    ref.componentInstance.selectedTab = RECORDINGS_TAB_INDEX;
  }

  private startProgressTimer(id: number) {
    this.stopProgressTimer();

    const rec = this.recordingService.recordings$.value.find(r => r.id === id);
    this.playDurationMs = rec?.duration_ms || 0;
    this.playStartTime = performance.now();
    this.progress = 0;
    this.elapsedMs = 0;

    if (this.playDurationMs <= 0) return;

    const tick = () => {
      const elapsed = performance.now() - this.playStartTime;
      this.elapsedMs = Math.min(elapsed, this.playDurationMs);
      this.progress = Math.min(100, (elapsed / this.playDurationMs) * 100);
      this.cdr.markForCheck();

      if (this.progress < 100 && this.playing) {
        this.animFrameId = requestAnimationFrame(tick);
      }
    };
    this.animFrameId = requestAnimationFrame(tick);
  }

  private stopProgressTimer() {
    if (this.animFrameId !== null) {
      cancelAnimationFrame(this.animFrameId);
      this.animFrameId = null;
    }
  }

  formatTime(ms: number): string {
    const totalSec = Math.floor(ms / 1000);
    const min = Math.floor(totalSec / 60);
    const sec = totalSec % 60;
    return `${min}:${sec.toString().padStart(2, '0')}`;
  }
}
