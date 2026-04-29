import { Component } from '@angular/core';
import { AsyncPipe, DecimalPipe } from '@angular/common';
import { MatExpansionModule } from '@angular/material/expansion';
import { RigService } from '../../services/rig.service';

@Component({
  selector: 'app-meters',
  standalone: true,
  imports: [AsyncPipe, DecimalPipe, MatExpansionModule],
  templateUrl: './meters.html',
  styleUrl: './meters.scss',
})
export class MetersComponent {
  constructor(public rig: RigService) {}

  strengthPercent(value: number): number {
    return Math.min(Math.max(((value + 70) / 110) * 100, 0), 100);
  }

  swrPercent(value: number): number {
    return Math.max(Math.min((value - 1) * 50, 100), 0);
  }

  swrColor(value: number): string {
    if (value <= 1.5) return '#4CAF50';
    if (value <= 2.0) return '#F0E68C';
    if (value <= 3.0) return '#FFA500';
    return '#FF0000';
  }

  alcPercent(value: number): number {
    return Math.max(Math.min((value + 30) * 3.33, 100), 0);
  }
}
