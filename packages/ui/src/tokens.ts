/**
 * Every colour in the product (PLAN.md section 4). `pnpm --filter @clinickel/ui tokens`
 * turns these into CSS; components never write a colour of their own.
 */
const light = {
  page: '#FAFAFA',
  surface: '#FFFFFF',
  raised: '#F4F2ED',
  border: '#E4E2DC', // decoration only: too faint to be the sole outline of a control
  'border-strong': '#857F74',
  ink: '#1B1916',
  muted: '#625D54',
  accent: '#A6E40E', // a fill, never text
  'accent-hover': '#95CD0C',
  'on-accent': '#1B1916',
  focus: '#1B1916', // lime is invisible on a light page
  ai: '#5E44FF', // only for "AI wrote this, not yet confirmed"
  'ai-soft': '#EEEBFF',
  'on-ai': '#FFFFFF',
  danger: '#B42318',
  'danger-soft': '#FDECEA',
  warning: '#8A5300',
  'warning-soft': '#FFF3DB',
  info: '#175CD3',
  'info-soft': '#E8F1FE',
  'panel-warm': '#EFEDE6',
  'panel-sage': '#E6EBE0',
  'panel-mist': '#E4EAEE',
  inverse: '#1B1916',
  'on-inverse': '#F4F2ED',
  scrim: '#1B1916', // dims the screen behind a dialog
  'series-1': '#257DE0', // chart series, in this order; never a clinical state
  'series-2': '#D9601C',
  'series-3': '#008A6E',
};

export type ColorToken = keyof typeof light;
export type ThemeName = 'light' | 'dark';

const dark: Record<ColorToken, string> = {
  page: '#12110F',
  surface: '#1B1916',
  raised: '#252320',
  border: '#35322D',
  'border-strong': '#7F796E',
  ink: '#F4F2ED',
  muted: '#A9A397',
  accent: '#A6E40E',
  'accent-hover': '#95CD0C',
  'on-accent': '#1B1916',
  focus: '#A6E40E',
  ai: '#9C8CFF',
  'ai-soft': '#28234A',
  'on-ai': '#1B1916',
  danger: '#FF8A80',
  'danger-soft': '#3A1D1A',
  warning: '#F5B84B',
  'warning-soft': '#372A12',
  info: '#84B6FF',
  'info-soft': '#16283F',
  'panel-warm': '#2A2721',
  'panel-sage': '#222820',
  'panel-mist': '#1F272C',
  inverse: '#2F2C27',
  'on-inverse': '#F4F2ED',
  scrim: '#000000',
  'series-1': '#338CED',
  'series-2': '#E76624',
  'series-3': '#00A888',
};

export const themes: Record<ThemeName, Record<ColorToken, string>> = { light, dark };

export const colorTokens = Object.keys(light) as ColorToken[];
