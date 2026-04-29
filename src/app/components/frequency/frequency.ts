import { Component, OnInit, OnDestroy } from '@angular/core';
import { AsyncPipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatSelectModule } from '@angular/material/select';
import { Subscription } from 'rxjs';
import { RigService } from '../../services/rig.service';

@Component({
  selector: 'app-frequency',
  standalone: true,
  imports: [AsyncPipe, FormsModule, MatButtonModule, MatIconModule, MatFormFieldModule, MatInputModule, MatSelectModule],
  templateUrl: './frequency.html',
  styleUrl: './frequency.scss',
})
export class FrequencyComponent implements OnInit, OnDestroy {
  freqDisplay = '14.200000';
  private sub!: Subscription;
  private editing = false;

  modes = ['USB','LSB','CW','CWR','RTTY','RTTYR','AM','FM','WFM','AMS',
           'PKTLSB','PKTUSB','PKTFM','ECSSUSB','ECSSLSB','FA','SAM','SAL','SAH','DSB'];
  vfos = [
    { value: 'VFOA', label: 'VFO A' },
    { value: 'VFOB', label: 'VFO B' },
    { value: 'Main', label: 'Main' },
    { value: 'Sub', label: 'Sub' },
  ];

  constructor(public rig: RigService) {}

  ngOnInit() {
    this.sub = this.rig.frequency$.subscribe(hz => {
      if (!this.editing) {
        this.freqDisplay = (hz / 1_000_000).toFixed(6);
      }
    });
  }

  ngOnDestroy() {
    this.sub.unsubscribe();
  }

  onFocus() { this.editing = true; }

  onBlur() {
    this.editing = false;
    this.submitFreq();
  }

  onKeydown(event: KeyboardEvent) {
    if (event.key === 'Enter') this.submitFreq();
  }

  submitFreq() {
    const v = parseFloat(this.freqDisplay);
    if (!isNaN(v)) this.rig.setFrequency(v);
  }

  adjustFreq(delta: number) {
    this.rig.adjustFreq(delta);
  }
}
