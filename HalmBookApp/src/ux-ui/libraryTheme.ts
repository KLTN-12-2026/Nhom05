// Warm surfaces with separate colors for accent text and filled controls.
const light = {
  page: '#F7F5F0',
  surface: '#FFFFFF',
  inset: '#F2EFE9',
  border: '#E6E1D8',
  text: '#242321',
  secondary: '#625E57',
  accent: '#35695F',
  accentFill: '#35695F',
  onAccent: '#FFFFFF',
  accentTint: '#EFF4F2',
  accentBorder: '#D1DFDA',
  tierProgress: '#306D80',
  warning: '#80583D',
  warningTint: '#FFF9EB',
  danger: '#A22830',
  dangerTint: '#FFF1F2',
  dangerBorder: '#FECACA',
};

const dark: typeof light = {
  page: '#181716',
  surface: '#242321',
  inset: '#2D2B28',
  border: '#383633',
  text: '#F7F5F0',
  secondary: '#A39F99',
  accent: '#9FC7BC',
  accentFill: '#31564F',
  onAccent: '#F7F5F0',
  accentTint: '#263632',
  accentBorder: '#405750',
  tierProgress: '#8FC3B5',
  warning: '#D6B990',
  warningTint: '#332B24',
  danger: '#FCA5A5',
  dangerTint: '#392528',
  dangerBorder: '#63393E',
};

export type LibraryTheme = typeof light;
export const getLibraryTheme = (isDark: boolean): LibraryTheme => isDark ? dark : light;

const profileDark: LibraryTheme = {
  ...dark,
  accent: '#E5A93C',
  accentFill: '#E5A93C',
  onAccent: '#181716',
  accentTint: '#342C20',
  accentBorder: '#594831',
  warning: '#F0D4B5',
  warningTint: '#382C22',
};

export const getProfileTheme = (isDark: boolean): LibraryTheme => isDark ? profileDark : light;
