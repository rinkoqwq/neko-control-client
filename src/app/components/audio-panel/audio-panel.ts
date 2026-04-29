import { Component, ChangeDetectionStrategy } from '@angular/core';
import { AsyncPipe } from '@angular/common';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { MatExpansionModule } from '@angular/material/expansion';
import { AudioService } from '../../services/audio.service';

@Component({
  selector: 'app-audio-panel',
  standalone: true,
  imports: [AsyncPipe, MatButtonModule, MatIconModule, MatExpansionModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './audio-panel.html',
  styleUrl: './audio-panel.scss',
})
export class AudioPanelComponent {
  constructor(public audio: AudioService) {}
}
