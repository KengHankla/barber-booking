import type { ThemeConfig } from 'antd';

/**
 * Ant Design theme for the dashboard and auth pages (ADR-0008). Values mirror
 * src/styles/tokens.css (docs/design/design-tokens.md); antd needs literal colours (it derives
 * hover/active shades from them), so the hex values are repeated here and a unit test keeps
 * both files in sync. Change a colour in tokens.css and here together.
 */
export const designTokens = {
  primary600: '#9d2f5b',
  primary700: '#7e2349',
  primary100: '#f7e6ed',
  ink900: '#1f1a1d',
  ink600: '#655d62',
  borderStrong: '#8a8187',
  borderSubtle: '#e4dde0',
  bg: '#fbf8f6',
  surface: '#ffffff',
  focusRing: '#1f5fd1',
  confirmedFg: '#1e6b3a',
  confirmedBg: '#e3f3e8',
  holdFg: '#7a4b00',
  holdBg: '#fff3d6',
  danger: '#b3261e',
  dangerBg: '#fce8e6',
  info: '#1f5fd1',
  infoBg: '#e6eefb',
} as const;

/** CSS variable each design token comes from (checked by antd-theme.test.ts). */
export const tokenCssVar: Record<keyof typeof designTokens, string> = {
  primary600: '--color-primary-600',
  primary700: '--color-primary-700',
  primary100: '--color-primary-100',
  ink900: '--color-ink-900',
  ink600: '--color-ink-600',
  borderStrong: '--color-border-strong',
  borderSubtle: '--color-border-subtle',
  bg: '--color-bg',
  surface: '--color-surface',
  focusRing: '--color-focus-ring',
  confirmedFg: '--status-confirmed-fg',
  confirmedBg: '--status-confirmed-bg',
  holdFg: '--status-hold-fg',
  holdBg: '--status-hold-bg',
  danger: '--color-danger',
  dangerBg: '--color-danger-bg',
  info: '--color-info',
  infoBg: '--color-info-bg',
};

const t = designTokens;

/** Touch target >= 44px (design-tokens.md section 5). */
const CONTROL_HEIGHT = 44;

export const antdTheme: ThemeConfig = {
  // One antd version in the app: no hash class needed (smaller CSS, simpler overrides).
  hashed: false,
  token: {
    colorPrimary: t.primary600,
    colorLink: t.primary600,
    colorLinkHover: t.primary700,
    colorText: t.ink900,
    colorTextSecondary: t.ink600,
    colorTextDescription: t.ink600,
    colorTextPlaceholder: t.ink600,
    colorBorder: t.borderStrong,
    colorBorderSecondary: t.borderSubtle,
    colorSplit: t.borderSubtle,
    colorBgLayout: t.bg,
    colorBgContainer: t.surface,
    colorBgElevated: t.surface,
    colorError: t.danger,
    colorErrorBg: t.dangerBg,
    colorSuccess: t.confirmedFg,
    colorSuccessBg: t.confirmedBg,
    colorWarning: t.holdFg,
    colorWarningBg: t.holdBg,
    colorInfo: t.info,
    colorInfoBg: t.infoBg,
    // next/font sets --font-plex-sans-thai; --font-sans adds the Thai fallbacks (tokens.css).
    fontFamily: 'var(--font-sans)',
    fontSize: 16,
    fontSizeSM: 14,
    fontSizeHeading1: 26,
    fontSizeHeading2: 22,
    fontSizeHeading3: 20,
    // Thai needs taller lines than Latin (design-tokens.md section 2).
    lineHeight: 1.6,
    borderRadius: 6,
    borderRadiusSM: 6,
    borderRadiusLG: 10,
    controlHeight: CONTROL_HEIGHT,
    controlHeightLG: 48,
    controlHeightSM: 36,
    motionDurationFast: '0.12s',
    motionDurationMid: '0.2s',
    lineWidthFocus: 3,
  },
  components: {
    Layout: {
      bodyBg: t.bg,
      headerBg: t.surface,
      headerColor: t.ink900,
      headerHeight: 'auto',
      headerPadding: '8px 16px',
      siderBg: t.surface,
      lightSiderBg: t.surface,
    },
    Menu: {
      itemHeight: CONTROL_HEIGHT,
      itemColor: t.ink900,
      itemHoverBg: t.primary100,
      itemSelectedBg: t.primary100,
      itemSelectedColor: t.primary700,
      itemBorderRadius: 6,
      activeBarBorderWidth: 0,
    },
    Button: {
      fontWeight: 600,
      primaryShadow: 'none',
      defaultShadow: 'none',
      defaultColor: t.primary600,
      defaultBorderColor: t.borderStrong,
    },
    Form: {
      labelColor: t.ink900,
      labelFontSize: 16,
      verticalLabelPadding: '0 0 4px',
      itemMarginBottom: 16,
    },
    Alert: {
      withDescriptionPadding: '12px 16px',
    },
  },
};
