import { Component } from '@angular/core';
import { AsyncPipe } from '@angular/common';
import { MatSlideToggleModule } from '@angular/material/slide-toggle';
import { MatExpansionModule } from '@angular/material/expansion';
import { RigService, FuncCap } from '../../services/rig.service';

@Component({
  selector: 'app-functions',
  standalone: true,
  imports: [AsyncPipe, MatSlideToggleModule, MatExpansionModule],
  templateUrl: './functions.html',
  styleUrl: './functions.scss',
})
export class FunctionsComponent {
  funcs: FuncCap[] = [];

  constructor(public rig: RigService) {
    this.rig.funcCaps$.subscribe(caps => {
      this.funcs = caps;
    });
  }

  onToggle(name: string, checked: boolean) {
    this.rig.functions$.next({ ...this.rig.functions$.value, [name]: checked });
    this.rig.setFunc(name, checked);
  }
}
