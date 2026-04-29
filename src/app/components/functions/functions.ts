import { Component } from '@angular/core';
import { AsyncPipe } from '@angular/common';
import { MatSlideToggleModule } from '@angular/material/slide-toggle';
import { MatExpansionModule } from '@angular/material/expansion';
import { RigService } from '../../services/rig.service';

@Component({
  selector: 'app-functions',
  standalone: true,
  imports: [AsyncPipe, MatSlideToggleModule, MatExpansionModule],
  templateUrl: './functions.html',
  styleUrl: './functions.scss',
})
export class FunctionsComponent {
  funcs = [
    { key: 'VOX', label: 'VOX' },
    { key: 'TONE', label: 'TONE' },
    { key: 'TSQL', label: 'TSQL' },
    { key: 'MON', label: 'Monitor' },
    { key: 'TUNER', label: 'Tuner' },
    { key: 'NB', label: 'NB' },
    { key: 'ANF', label: 'ANF' },
    { key: 'COMP', label: 'COMP' },
  ];

  constructor(public rig: RigService) {}

  onToggle(key: string, checked: boolean) {
    this.rig.setFunc(key, checked);
  }
}
