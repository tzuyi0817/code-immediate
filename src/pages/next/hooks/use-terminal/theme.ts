import type { ITheme } from '@xterm/xterm';

/**
 * 終端機的配色。
 *
 * xterm 預設的 ANSI 色盤在純黑底上偏暗，
 * 這裡換成在黑底上對比足夠的一組；要調整某個顏色時改這裡即可。
 */
export const TERMINAL_THEME: ITheme = {
  background: '#000000',
  foreground: '#e5e5e5',
  cursor: '#ffffff',
  cursorAccent: '#000000',
  selectionBackground: 'rgb(252 200 0 / 0.3)',
  black: '#3b4252',
  red: '#f14c4c',
  green: '#23d18b',
  yellow: '#f5f543',
  blue: '#5aa9ff',
  magenta: '#d98cf0',
  cyan: '#29b8db',
  white: '#e5e5e5',
  brightBlack: '#808080',
  brightRed: '#ff7b72',
  brightGreen: '#56e3a8',
  brightYellow: '#fff78a',
  brightBlue: '#8cc4ff',
  brightMagenta: '#e9b3f7',
  brightCyan: '#6fd9f0',
  brightWhite: '#ffffff',
};
