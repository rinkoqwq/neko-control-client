import { Component } from '@angular/core';
import { AsyncPipe } from '@angular/common';
import { MatSliderModule } from '@angular/material/slider';
import { MatSlideToggleModule } from '@angular/material/slide-toggle';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatSelectModule } from '@angular/material/select';
import { MatExpansionModule } from '@angular/material/expansion';
import { RigService, LevelCap } from '../../services/rig.service';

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

const LEVEL_LABELS: Record<string, string> = {
  AF: 'AF Gain', RF: 'RF Gain', SQL: 'SQL', RFPOWER: 'RF Power',
  IF: 'IF Shift', APF: 'APF', NR: 'NR', NB: 'NB',
  MICGAIN: 'Mic Gain', COMP: 'Comp', VOXGAIN: 'VOX Gain',
  ANTIVOX: 'Anti VOX', MONITOR_GAIN: 'Monitor', BALANCE: 'Balance',
  PBT_IN: 'PBT In', PBT_OUT: 'PBT Out',
  CWPITCH: 'CW Pitch', KEYSPD: 'Key Speed', NOTCHF: 'Notch',
  VOXDELAY: 'VOX Delay', BKINDL: 'BK-In Delay', BKIN_DLYMS: 'BK-In Delay',
  SLOPE_LOW: 'Slope Low', SLOPE_HIGH: 'Slope High',
  USB_AF: 'USB AF', USB_AF_INPUT: 'USB AF In',
  PREAMP: 'Preamp', ATT: 'Attenuator', AGC: 'AGC', AGC_TIME: 'AGC Time',
};

const INT_RANGES: Record<string, { min: number; max: number }> = {
  IF: { min: -1200, max: 1200 },
  CWPITCH: { min: 300, max: 1000 },
  KEYSPD: { min: 1, max: 60 },
  NOTCHF: { min: 0, max: 5000 },
  BKINDL: { min: 0, max: 1000 },
  BKIN_DLYMS: { min: 0, max: 3000 },
  SLOPE_LOW: { min: 0, max: 2000 },
  SLOPE_HIGH: { min: 0, max: 5000 },
  VOXDELAY: { min: 0, max: 3000 },
  AGC_TIME: { min: 0, max: 5000 },
};

const FUNC_ASSOC: Record<string, string> = { NR: 'NR', NB: 'NB' };

const SELECT_DEFS: Record<string, { options: { value: number; label: string }[] }> = {
  AGC: { options: [
    { value: 0, label: 'OFF' }, { value: 1, label: 'SUPERFAST' }, { value: 2, label: 'FAST' },
    { value: 3, label: 'SLOW' }, { value: 4, label: 'USER' }, { value: 5, label: 'MEDIUM' },
    { value: 6, label: 'AUTO' },
  ]},
  PREAMP: { options: [
    { value: 0, label: 'Off' }, { value: 10, label: 'Level 1' }, { value: 20, label: 'Level 2' },
  ]},
  ATT: { options: [
    { value: 0, label: 'Off' }, { value: 1, label: 'On' },
  ]},
};

@Component({
  selector: 'app-levels',
  standalone: true,
  imports: [AsyncPipe, MatSliderModule, MatSlideToggleModule, MatFormFieldModule, MatSelectModule, MatExpansionModule],
  templateUrl: './levels.html',
  styleUrl: './levels.scss',
})
export class LevelsComponent {
  sliders: SliderLevel[] = [];
  selects: SelectLevel[] = [];
  readonly Math = Math;

  constructor(public rig: RigService) {
    this.rig.levelCaps$.subscribe(caps => this.buildLists(caps));
  }

  private buildLists(caps: LevelCap[]) {
    const sliders: SliderLevel[] = [];
    const selects: SelectLevel[] = [];

    for (const cap of caps) {
      if (cap.readOnly || !cap.canSet) continue;

      const label = LEVEL_LABELS[cap.name] || cap.name;

      if (SELECT_DEFS[cap.name]) {
        selects.push({ key: cap.name, label, options: SELECT_DEFS[cap.name].options });
        continue;
      }

      if (cap.isFloat) {
        sliders.push({ key: cap.name, label, min: 0, max: 100, percent: true, func: FUNC_ASSOC[cap.name] });
      } else {
        const range = INT_RANGES[cap.name] || { min: 0, max: 100 };
        sliders.push({ key: cap.name, label, ...range, percent: false });
      }
    }

    this.sliders = sliders;
    this.selects = selects;
  }

  getDisplayValue(level: SliderLevel, rawValue: number): string {
    if (level.percent) return `${Math.round(rawValue * 100)}%`;
    return `${Math.round(rawValue)}`;
  }

  getSliderValue(level: SliderLevel, rawValue: number): number {
    return level.percent ? rawValue * 100 : rawValue;
  }

  onSliderChange(level: SliderLevel, sliderValue: number) {
    const v = level.percent ? sliderValue / 100 : Math.round(sliderValue);
    this.rig.levels$.next({ ...this.rig.levels$.value, [level.key]: v });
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
