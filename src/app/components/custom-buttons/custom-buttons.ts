import { Component, ChangeDetectionStrategy, ChangeDetectorRef } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatExpansionModule } from '@angular/material/expansion';
import { RigService } from '../../services/rig.service';
import { RigProfileService, CustomButton } from '../../services/rig-profile.service';
import { LogService } from '../../services/log.service';

@Component({
  selector: 'app-custom-buttons',
  standalone: true,
  imports: [MatButtonModule, MatExpansionModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './custom-buttons.html',
  styleUrl: './custom-buttons.scss',
})
export class CustomButtonsComponent {
  buttons: CustomButton[] = [];
  sending = new Set<number>();

  constructor(
    private rig: RigService,
    private profileService: RigProfileService,
    private log: LogService,
    private cdr: ChangeDetectorRef,
  ) {
    this.profileService.loadProfiles();
    this.rig.activeProfileId$.subscribe(() => this.refresh());
    this.profileService.profiles$.subscribe(() => this.refresh());
  }

  private refresh() {
    const id = this.rig.activeProfileId$.value;
    const profile = this.profileService.profiles$.value.find(p => p.id === id);
    this.buttons = profile?.data?.custom_buttons ?? [];
    this.cdr.markForCheck();
  }

  async onPress(btn: CustomButton, idx: number) {
    if (this.sending.has(idx)) return;
    this.sending.add(idx);
    this.cdr.markForCheck();
    try {
      const reply = await this.rig.sendCommand(btn.command);
      if (reply) {
        this.log.addLog(`[Cmd] ${btn.label}: ${reply}`, 'info');
      }
    } catch (e: any) {
      this.log.addLog(`[Cmd] ${btn.label} failed: ${e.message}`, 'error');
    }
    this.sending.delete(idx);
    this.cdr.markForCheck();
  }
}
