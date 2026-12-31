const i = (d: string, v = '0 0 24 24') => `<svg viewBox="${v}" aria-hidden="true">${d}</svg>`;
const L = 'fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"';
export const ICONS = {
  ping: i(
    `<g ${L}><circle cx="12" cy="12" r="2.2" fill="currentColor"/><path d="M7.2 16.8a6.8 6.8 0 0 1 0-9.6M16.8 7.2a6.8 6.8 0 0 1 0 9.6M4.2 19.8a11 11 0 0 1 0-15.6M19.8 4.2a11 11 0 0 1 0 15.6"/></g>`,
  ),
  torpedo: i(
    `<g ${L}><path d="M2.5 12c0-1.9 1.7-3.2 4-3.2h10.8l3 3.2-3 3.2H6.500c-2.300 0-4-1.300-4-3.200z"/><path d="M17.300 8.800 21 6v3.500M17.300 15.200 21 18v-3.500M7.500 8.800v6.400"/></g>`,
  ),
  decoy: i(
    `<g ${L}><circle cx="8" cy="15" r="3.600"/><circle cx="15.500" cy="10" r="2.700"/><circle cx="9.500" cy="6" r="1.800"/><circle cx="17.500" cy="17.500" r="1.500"/></g>`,
  ),
  room: i(
    `<g ${L}><circle cx="12" cy="12" r="7"/><circle cx="12" cy="12" r="2"/><path d="M12 5V2M12 22v-3M5 12H2M22 12h-3M7 7 5 5M19 19l-2-2M17 7l2-2M5 19l2-2M12 10V5M10.300 13l-4.300 2.500M13.700 13l4.300 2.500"/></g>`,
  ),
  outside: i(
    `<g ${L}><path d="M2 14.500c2-2.300 5-3 9-3s8.500.7 11 3c-2.500 2.500-6.500 3.500-11 3.500s-7.500-1-9-3.500z"/><path d="M10 11.500 11 7h3.500l.8 4.700M12.500 7V4"/></g>`,
  ),
  scope: i(
    `<g ${L}><path d="M10 21V6h4v15M10 6 8 3h9v5h-3"/><path d="M3 17c1.500-1.200 3-1.200 4.500 0M16.500 17c1.500-1.200 3-1.200 4.500 0"/></g>`,
  ),
  pause: i('<path d="M7 5h3.500v14H7zM13.500 5H17v14h-3.500z" fill="currentColor"/>'),
  play: i('<path d="M7 4.500v15l12-7.500z" fill="currentColor"/>'),
  skip: i('<path d="M3.500 5.500v13l8.500-6.500zM12.500 5.500v13l8.500-6.500z" fill="currentColor"/>'),
  sound: i(
    `<g ${L}><path d="M4 9.500v5h3.500L12 18.500v-13L7.500 9.500z"/><path d="M15.500 9a4.200 4.200 0 0 1 0 6M18.200 6.500a8 8 0 0 1 0 11"/></g>`,
  ),
  mute: i(`<g ${L}><path d="M4 9.500v5h3.500L12 18.500v-13L7.500 9.500zM16 9.500l5 5M21 9.500l-5 5"/></g>`),
  centre: i(`<g ${L}><circle cx="12" cy="12" r="6"/><path d="M12 2.500v4M12 17.500v4M2.500 12h4M17.500 12h4"/></g>`),
  done: i(`<path d="m6 12.500 4 4 8-9" ${L}/>`),
  unseen: i(
    `<g ${L}><path d="M8 15.500c-1-1.500-1.500-3-1.500-4.800A5.300 5.300 0 0 1 12 5.200c3 0 5.300 2.200 5.300 5.200 0 3.800-3.600 4.200-3.600 6.600 0 1.500-1 2.500-2.300 2.500"/><path d="M4 4l16 16"/></g>`,
  ),
  hull: i(`<g ${L}><path d="M12 3.500 5 6v5.500c0 4.300 2.800 7.300 7 9 4.200-1.700 7-4.700 7-9V6z"/></g>`),
};
