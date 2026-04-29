import { Component } from '@angular/core';
import { AsyncPipe } from '@angular/common';
import { RigService } from '../../services/rig.service';
import { AudioService } from '../../services/audio.service';

@Component({
  selector: 'app-status-bar',
  standalone: true,
  imports: [AsyncPipe],
  templateUrl: './status-bar.html',
  styleUrl: './status-bar.scss',
})
export class StatusBarComponent {
  constructor(public rig: RigService, public audio: AudioService) {}
}
