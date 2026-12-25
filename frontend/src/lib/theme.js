import { createTheme } from '@mantine/core';

/** Colours, type and corner sizes read from hungora.com. */
export const theme = createTheme({
  colors: {
    blue: ['#eef4fc', '#e1ecfa', '#cfe0f6', '#a9c9ec', '#7fb0de', '#4f93cd', '#1c78c4', '#0e5fa4', '#0c4f89', '#0c2f4e'],
    gold: ['#fff8ea', '#feeecb', '#fde0a0', '#fbd075', '#fabf4a', '#f9a91b', '#e0920a', '#c8820c', '#965f06', '#7a4e05'],
    green: ['#ebf8f2', '#d3f0e2', '#a8e0c6', '#78cda6', '#4cb988', '#1f9d6b', '#1a8a5e', '#167550', '#125f41', '#0d4a33'],
    red: ['#fdf0f0', '#fadcdb', '#f3b5b3', '#eb8a87', '#e26361', '#d94643', '#d4393a', '#cd302b', '#ac2622', '#8a1d1a'],
    gray: ['#f6f9fd', '#eef3f9', '#dde6f0', '#c8d5e3', '#9aabba', '#6b7f92', '#566b80', '#42586d', '#26435e', '#0c2f4e'],
  },
  primaryColor: 'blue',
  primaryShade: 7,
  black: '#0c2f4e',
  fontFamily: "Inter, system-ui, sans-serif",
  fontFamilyMonospace: "'Space Mono', ui-monospace, monospace",
  headings: { fontFamily: "'Space Grotesk', system-ui, sans-serif", fontWeight: '600', sizes: { h1: { fontSize: '1.5rem' }, h2: { fontSize: '1.2rem' }, h3: { fontSize: '1.02rem' } } },
  radius: { xs: '3px', sm: '4px', md: '6px', lg: '8px', xl: '12px' },
  defaultRadius: 'sm',
  shadows: { xs: '0 1px 2px rgba(12,47,78,.06)', sm: '0 2px 8px -2px rgba(12,47,78,.1)', md: '0 10px 28px -12px rgba(12,47,78,.22)', xl: '0 24px 60px -20px rgba(12,47,78,.35)' },
  components: {
    Button: { defaultProps: { fw: 600 } },
    Modal: { defaultProps: { centered: true, overlayProps: { color: '#0c2f4e', backgroundOpacity: 0.45 }, transitionProps: { duration: 160 } }, styles: { title: { fontFamily: 'var(--mantine-font-family-headings)', fontWeight: 600, fontSize: '1.1rem' } } },
    Drawer: { defaultProps: { overlayProps: { color: '#0c2f4e', backgroundOpacity: 0.45 } }, styles: { title: { fontFamily: 'var(--mantine-font-family-headings)', fontWeight: 600, fontSize: '1.1rem' } } },
    Tooltip: { defaultProps: { openDelay: 350 } },
    NumberInput: { defaultProps: { hideControls: true } },
    Table: { defaultProps: { verticalSpacing: 'sm' } },
  },
});
