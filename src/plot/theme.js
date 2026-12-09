// The plot's colors per theme. They mirror the CSS variables in index.css, which a canvas can't read for free.

// Trace palettes. Dark: the accent blue plus the Tokyo-Night-style hues echotops already defines
// (--tn_orange, --tn_green, --tn_purple, --tn_cyan, ...). Light: the same hues pushed darker so every
// line keeps contrast against a white plot.
const COLORWAYS = {
  Dark: [
    '#7c98ff',
    '#f2a36f',
    '#a8cd76',
    '#b69bf1',
    '#55b6d4',
    '#ff8fab',
    '#e6c76b',
    '#9dd8fb',
    '#6fdcc0',
    '#c0c4d0',
  ],
  Light: [
    '#3f58c9',
    '#d9742c',
    '#5f9a2a',
    '#8a5fd0',
    '#1f8fb0',
    '#c24b72',
    '#a8902a',
    '#4f95c4',
    '#27a283',
    '#6b7186',
  ],
}

export const colorwayFor = (theme) => COLORWAYS[theme] ?? COLORWAYS.Dark

// Plot chrome matches the page: the paper is the card color (--surface) so the plot sits flush in its card.
export const THEME_COLORS = {
  Dark: { paper: '#17181e', font: '#e6e7ec', muted: '#989aa5', grid: '#2a2c35', accent: '#7c98ff' },
  Light: { paper: '#ffffff', font: '#1b1d24', muted: '#5d6070', grid: '#e3e6ee', accent: '#3f58c9' },
}
