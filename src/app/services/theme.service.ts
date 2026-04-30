import { Injectable } from '@angular/core';

export interface ThemeOption {
  id: string;
  label: string;
  color: string;
  dark: boolean;
}

const STORAGE_KEY = 'neko-theme';

@Injectable({ providedIn: 'root' })
export class ThemeService {
  readonly themes: ThemeOption[] = [
    { id: 'azure-light', label: 'Azure',  color: '#0078D4', dark: false },
    { id: 'azure-dark',  label: 'Azure',  color: '#4FC3F7', dark: true },
    { id: 'rose-light',  label: 'Rose',   color: '#E91E63', dark: false },
    { id: 'rose-dark',   label: 'Rose',   color: '#F48FB1', dark: true },
    { id: 'cyan-light',  label: 'Cyan',   color: '#00BCD4', dark: false },
    { id: 'cyan-dark',   label: 'Cyan',   color: '#4DD0E1', dark: true },
  ];

  current: ThemeOption;

  constructor() {
    const saved = localStorage.getItem(STORAGE_KEY) || 'azure-light';
    this.current = this.themes.find(t => t.id === saved) || this.themes[0];
    this.apply(this.current);
  }

  set(theme: ThemeOption) {
    this.current = theme;
    localStorage.setItem(STORAGE_KEY, theme.id);
    this.apply(theme);
  }

  private apply(theme: ThemeOption) {
    const el = document.documentElement;
    el.className = el.className.replace(/theme-\S+/g, '').trim();
    el.classList.add(`theme-${theme.id}`);
  }
}
