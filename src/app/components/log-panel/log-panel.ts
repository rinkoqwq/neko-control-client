import { Component, ElementRef, ViewChild, AfterViewChecked } from '@angular/core';
import { AsyncPipe } from '@angular/common';
import { LogService, LogEntry } from '../../services/log.service';

@Component({
  selector: 'app-log-panel',
  standalone: true,
  imports: [AsyncPipe],
  templateUrl: './log-panel.html',
  styleUrl: './log-panel.scss',
})
export class LogPanelComponent implements AfterViewChecked {
  @ViewChild('logArea') logArea!: ElementRef<HTMLDivElement>;

  constructor(public log: LogService) {}

  ngAfterViewChecked() {
    if (this.logArea) {
      this.logArea.nativeElement.scrollTop = this.logArea.nativeElement.scrollHeight;
    }
  }

  trackByIndex(index: number): number {
    return index;
  }
}
