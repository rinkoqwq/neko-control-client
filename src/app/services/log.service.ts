import { Injectable } from '@angular/core';
import { BehaviorSubject } from 'rxjs';

export interface LogEntry {
  time: string;
  message: string;
  type: 'info' | 'success' | 'error' | 'warn' | '';
}

@Injectable({ providedIn: 'root' })
export class LogService {
  private readonly entries$ = new BehaviorSubject<LogEntry[]>([]);
  readonly logs$ = this.entries$.asObservable();

  addLog(message: string, type: LogEntry['type'] = '') {
    const entry: LogEntry = {
      time: new Date().toLocaleTimeString(),
      message,
      type,
    };
    const current = this.entries$.value;
    this.entries$.next([...current.slice(-200), entry]);
  }
}
