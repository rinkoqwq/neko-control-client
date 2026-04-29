import { Component, ChangeDetectionStrategy, CUSTOM_ELEMENTS_SCHEMA, ViewChild, ElementRef, AfterViewChecked, OnDestroy, NgZone } from '@angular/core';
import { AsyncPipe } from '@angular/common';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { MatExpansionModule } from '@angular/material/expansion';
import { MatSliderModule } from '@angular/material/slider';
import { AudioService } from '../../services/audio.service';
import { Subscription } from 'rxjs';
import 'weq8/ui';

@Component({
  selector: 'app-audio-panel',
  standalone: true,
  imports: [AsyncPipe, MatButtonModule, MatIconModule, MatExpansionModule, MatSliderModule],
  schemas: [CUSTOM_ELEMENTS_SCHEMA],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './audio-panel.html',
  styleUrl: './audio-panel.scss',
})
export class AudioPanelComponent implements AfterViewChecked, OnDestroy {
  @ViewChild('eqUI') eqUI!: ElementRef;
  @ViewChild('inputMeter') inputMeter!: ElementRef<HTMLDivElement>;
  @ViewChild('outputMeter') outputMeter!: ElementRef<HTMLDivElement>;
  private eqBound = false;
  private levelSubs: Subscription[] = [];

  constructor(public audio: AudioService, private zone: NgZone) {}

  ngAfterViewChecked() {
    if (this.eqUI?.nativeElement && this.audio.weq8Runtime && !this.eqBound) {
      this.eqBound = true;
      const el = this.eqUI.nativeElement;
      el.updateComplete.then(() => {
        el.runtime = this.audio.weq8Runtime;
      });
    }
    if (!this.audio.weq8Runtime) {
      this.eqBound = false;
    }

    if (this.inputMeter?.nativeElement && this.levelSubs.length === 0) {
      this.zone.runOutsideAngular(() => {
        this.levelSubs.push(
          this.audio.localLevel$.subscribe(v => {
            if (this.inputMeter?.nativeElement) this.inputMeter.nativeElement.style.width = v + '%';
          }),
          this.audio.remoteLevel$.subscribe(v => {
            if (this.outputMeter?.nativeElement) this.outputMeter.nativeElement.style.width = v + '%';
          }),
        );
      });
    }
  }

  ngOnDestroy() {
    this.levelSubs.forEach(s => s.unsubscribe());
  }

  onInputGainChange(value: number) {
    this.audio.setInputGain(value);
  }

  onOutputGainChange(value: number) {
    this.audio.setOutputGain(value);
  }
}
