// THE WEBSITE'S DESIGN TOKENS (Story 13.4, T2; epic-13 amendment 11 (f)).
//
// The one source of every color, type size, space, radius and fixed box the
// website draws, copied from `design-artifacts/D-Design-System/tokens.md` (the
// picked mocks' CSS, normalized there; Eric confirmed the folds in amendment
// 20). They are NOT the game's tokens: the game keeps `client/src/config.ts`
// (DESIGN.md) and nothing here is shared with it.
//
// Published as CSS custom properties in ONE served `<style>` written at build
// time (`site/styles.ts`), named exactly as tokens.md names them (`color-ink`
// → `--color-ink`), so a page rule reads like its spec. Every other site file
// names a `var(--…)`, never a literal: `tokens.test.ts` scans the site folder
// and sanctions color literals in THIS file only.
//
// Node-safe: plain data, read by the build-time page builder.

/** Colors, tints, overlays and the capture gradient (tokens.md § Color). */
const COLOR: Readonly<Record<string, string>> = {
  'color-bg': '#0b0d10',
  'color-page': '#06080a',
  'color-bar': '#000000',
  'color-surface-1': '#0b0f13',
  'color-surface-2': '#0d1013',
  'color-field': '#06080a',
  'color-line-1': '#1a1f25',
  'color-line-2': '#232a31',
  'color-line-3': '#3a434d',
  'color-edge-window': '#333a42',
  'color-ink': '#FFFFFF',
  'color-ink-2': '#C9CED6',
  'color-ink-3': '#A4ABB6',
  'color-ink-4': '#5d6670',
  'color-phosphor': '#00FF88',
  'color-phosphor-hover': '#7FFFC4',
  'color-on-phosphor': '#00140a',
  'tint-picked': 'rgba(0, 255, 136, 0.10)',
  'tint-live': 'rgba(0, 255, 136, 0.14)',
  'tint-row': 'rgba(255, 255, 255, 0.04)',
  'tint-hover': 'rgba(255, 255, 255, 0.08)',
  'tint-ghost': 'rgba(255, 255, 255, 0.10)',
  'edge-outline': 'rgba(255, 255, 255, 0.30)',
  'rule-separator': 'rgba(255, 255, 255, 0.20)',
  'color-red': '#FF4D4D',
  // A danger button's outline (tokens.md § Status: red 60%; Story 13.6).
  'edge-red': 'rgba(255, 77, 77, 0.60)',
  // A switch's off track and knob, its on track (tokens.md § Status, Phosphor).
  'track-off': '#2a3139',
  'knob-off': '#8a939e',
  'tint-track-on': 'rgba(0, 255, 136, 0.35)',
  // The picker's five-point stat shape (tokens.md § Phosphor).
  'tint-shape': 'rgba(0, 255, 136, 0.28)',
  'color-amber': '#FFB800',
  dim: 'rgba(0, 0, 0, 0.72)',
  'shadow-panel': '0 20px 60px rgba(0, 0, 0, 0.60)',
  // Front A's darkening over the capture (the mock's three stops: 93% black at
  // the left, 78% at 36%, 12% from 72%).
  'gradient-capture':
    'linear-gradient(90deg, rgba(0, 0, 0, 0.93) 0%, rgba(0, 0, 0, 0.78) 36%, rgba(0, 0, 0, 0.12) 72%)',
  // Front's title screen (1.1-front.md § Title screen, 2026-12-10): the capture
  // darkened evenly, black 72% → 62%, fading into the page at the bottom (the
  // picked mock's stops).
  'gradient-title':
    'linear-gradient(180deg, rgba(0, 0, 0, 0.72) 0%, rgba(0, 0, 0, 0.62) 70%, var(--color-page) 100%)',
  // Front's see-through top bar at the top of the page (Eric ruling 4,
  // amendment 20): a black fade 88% → 0%. Front only, and only until the page
  // is scrolled; every other page is solid.
  'bar-fade-front': 'linear-gradient(180deg, rgba(0, 0, 0, 0.88), rgba(0, 0, 0, 0))',
};

/** Type sizes (tokens.md § Type); nothing on the site is below `text-xs`. */
const TYPE: Readonly<Record<string, string>> = {
  'text-xs': '14px',
  'text-sm': '15px',
  'text-md': '16px',
  'text-lg': '18px',
  'text-xl': '20px',
  'text-2xl': '24px',
  'title-post': '40px',
  'title-page': '48px',
  'text-code': '64px',
  'text-hero': '76px',
  'font-sans': "Geist, system-ui, sans-serif",
  'font-mono': "'Geist Mono', ui-monospace, monospace",
};

/** Spacing, layout, radii and the fixed boxes (tokens.md § Spacing, Radius,
 *  Fixed sizes). */
const SPACE: Readonly<Record<string, string>> = {
  'space-3xs': '2px',
  'space-2xs': '4px',
  'space-xs': '8px',
  'space-sm': '12px',
  'space-md': '16px',
  'space-lg': '24px',
  'space-xl': '32px',
  'space-2xl': '48px',
  'space-3xl': '64px',
  'page-margin': '56px',
  'window-pad': '28px',
  'window-gap': '24px',
  'bar-h': '84px',
  'footer-h': '56px',
  'radius-sm': '4px',
  'radius-md': '8px',
  'size-setup-w': '240px',
  'size-setup-h': '52px',
  'size-play-w': '300px',
  'size-play-h': '52px',
  'size-icon-bar': '44px',
  'size-icon-glyph': '22px',
  // 160 × 600 wide skyscraper on every reading page (Eric 2026-12-11, epic-13
  // amendment 51 (6): "yeah fucking wide skyscraper size is best").
  'size-ad-w': '160px',
  'size-ad-h': '600px',
  // Story 13.5: the Play dialog, the lobby page (tokens.md § Fixed sizes).
  'size-btn': '52px',
  'size-tick-w': '140px',
  'size-tick-h': '44px',
  'size-icon-close': '40px',
  'size-tab': '52px',
  'size-berth': '44px',
  'size-switch-w': '44px',
  'size-switch-h': '24px',
  'size-knob': '18px',
  'window-w-play': '520px',
  // Story 13.6: the settings window (tokens.md § Fixed sizes).
  'window-w-settings': '900px',
  'size-control-w': '240px',
  'size-control-h': '44px',
  'size-row': '52px',
  'size-btn-dense': '44px',
  'size-tab-side': '48px',
};

/** Every token, in tokens.md order. */
export const SITE_TOKENS: Readonly<Record<string, string>> = { ...COLOR, ...TYPE, ...SPACE };

/** The `:root` rule publishing every token as `--<name>`. */
export function siteTokenCss(): string {
  const decls = Object.entries(SITE_TOKENS).map(([k, v]) => `--${k}:${v}`);
  return `:root{color-scheme:dark;${decls.join(';')}}`;
}
