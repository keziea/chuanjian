import type { ThemeId } from './types';

export interface ThemeMeta {
  id: ThemeId;
  name: string;
  tagline: string;
  paper: string;
  ink: string;
  accent: string;
  dark: boolean;
}

export const THEMES: ThemeMeta[] = [
  { id: 'warm', name: '暖笺', tagline: '米色稿纸 · 陶土朱砂', paper: '#faf3e6', ink: '#3b2f26', accent: '#b4552f', dark: false },
  { id: 'xuan', name: '宣纸', tagline: '素雅宣纸 · 靛青', paper: '#f7f3ea', ink: '#2d2924', accent: '#3e5f73', dark: false },
  { id: 'mist', name: '雾青', tagline: '雨后青瓷 · 竹青', paper: '#eef4ef', ink: '#24332d', accent: '#3f7661', dark: false },
  { id: 'sakura', name: '樱霞', tagline: '淡樱纸 · 胭脂', paper: '#fbf0ee', ink: '#432d30', accent: '#b24e63', dark: false },
  { id: 'pine', name: '松墨', tagline: '松烟墨绿 · 夜间', paper: '#1e2621', ink: '#d9e0d2', accent: '#8fb58b', dark: true },
  { id: 'night', name: '夜航', tagline: '深海军蓝 · 琥珀', paper: '#141b27', ink: '#d7ddea', accent: '#e0a45c', dark: true },
];

export const THEME_MAP = new Map<string, ThemeMeta>(THEMES.map((t) => [t.id, t]));

export function getTheme(id: string): ThemeMeta {
  return THEME_MAP.get(id) || THEMES[0];
}