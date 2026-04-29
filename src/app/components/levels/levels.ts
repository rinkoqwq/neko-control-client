import { Component } from '@angular/core';
import { AsyncPipe } from '@angular/common';
import { MatSliderModule } from '@angular/material/slider';
import { MatSlideToggleModule } from '@angular/material/slide-toggle';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatSelectModule } from '@angular/material/select';
import { MatExpansionModule } from '@angular/material/expansion';
import { RigService } from '../../services/rig.service';

interface SliderLevel {
  key: string;
  label: string;
  min: number;
  max: number;
  percent: boolean;
  func?: string;
}

interface SelectLevel {
  key: string;
  label: string;
  options: { value: number; label: string }[];
}

@Component({
  selector: 'app-levels',
  standalone: true,
  imports: [AsyncPipe, MatSliderModule, MatSlideToggleModule, MatFormFieldModule, MatSelectModule, MatExpansionModule],
  templateUrl: './levels.html',
  styleUrl: './levels.scss',
})
export class LevelsComponent {
  sliders: SliderLevel[] = [
    { key: 'AF', label: 'AF Gain', min: 0, max: 100, percent: true },
    { key: 'RF', label: 'RF Gain', min: 0, max: 100, percent: true },
    { key: 'SQL', label: 'SQL', min: 0, max: 100, percent: true },
    { key: 'RFPOWER', label: 'RF Power', min: 0, max: 100, percent: true },
    { key: 'IF', label: 'IF Shift', min: -1000, max: 1000, percent: false },
    { key: 'APF', label: 'APF', min: 0, max: 100, percent: true },
    { key: 'NR', label: 'NR', min: 0, max: 100, percent: true, func: 'NR' },
    { key: 'NB', label: 'NB', min: 0, max: 100, percent: true, func: 'NB' },
  ];

  selects: SelectLevel[] = [
    { key: 'PREAMP', label: 'Preamp', options: [
      { value: 0, label: 'Off' }, { value: 10, label: 'Level 1' }, { value: 20, label: 'Level 2' },
    ]},
    { key: 'ATT', label: 'Attenuator', options: [
      { value: 0, label: 'Off' }, { value: 1, label: 'On' },
    ]},
    { key: 'AGC', label: 'AGC', options: [
      { value: 0, label: 'OFF' }, { value: 1, label: 'SUPERFAST' }, { value: 2, label: 'FAST' },
      { value: 3, label: 'SLOW' }, { value: 4, label: 'USER' }, { value: 5, label: 'MEDIUM' },
      { value: 6, label: 'AUTO' },
    ]},
  ];

  readonly Math = Math;

  constructor(public rig: RigService) {}

  getDisplayValue(level: SliderLevel, rawValue: number): string {
    if (level.percent) return `${Math.round(rawValue * 100)}%`;
    return `${Math.round(rawValue)}`;
  }

  getSliderValue(level: SliderLevel, rawValue: number): number {
    return level.percent ? rawValue * 100 : rawValue;
  }

  onSliderChange(level: SliderLevel, sliderValue: number) {
    const v = level.percent ? sliderValue / 100 : (level.key === 'IF' ? Math.round(sliderValue) : sliderValue);
    this.rig.setLevel(level.key, v);
  }

  onSelectChange(key: string, value: number) {
    this.rig.setLevel(key, value);
  }

  getSelectDisplayValue(key: string, rawValue: number): string {
    const sel = this.selects.find(s => s.key === key);
    if (!sel) return '';
    const opt = sel.options.find(o => o.value === Math.round(rawValue));
    return opt?.label || '';
  }

  onFuncToggle(fn: string, checked: boolean) {
    this.rig.setFunc(fn, checked);
  }
}
