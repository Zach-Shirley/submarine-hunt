// The crew and Captain Ravn, drawn by hand in a few shapes: a dark room, and one lamp on each face.
import type { CrewId } from '../sim/crew.ts';

interface Look {
  back: [string, string];
  skin: [string, string];
  coat: [string, string];
  under: string;
  over: string;
}
const L: Record<CrewId | 'ravn', Look> = {
  // Lit by the green sound screen, with headphones on
  sound: {
    back: ['#12332f', '#071211'],
    skin: ['#8fb7a6', '#3c5148'],
    coat: ['#2f4a44', '#14211f'],
    under: '<path d="M28 47c-3-22 9-33 23-33s25 11 22 34c-1 9-3 17-6 22l-33 0c-4-6-5-14-6-23z" fill="#101715"/>',
    over: '<path d="M33 42c3-12 12-16 20-15 8 0 14 5 15 14-7-1-13-4-17-9-4 6-10 9-18 10z" fill="#131c19"/><path d="M29 47C28 26 39 17 51 17s23 9 22 30" fill="none" stroke="#9db5ac" stroke-width="2.6"/><rect x="25" y="42" width="8" height="16" rx="4" fill="#1b2724" stroke="#6f8c82"/><rect x="69" y="42" width="8" height="16" rx="4" fill="#1b2724" stroke="#6f8c82"/>',
  },
  // Broad, bearded, woollen hat, and a scarf on the needles
  torpedo: {
    back: ['#4a1a12', '#130605'],
    skin: ['#d08a63', '#5c2c1e'],
    coat: ['#4a3a30', '#1d1512'],
    under: '',
    over: '<path d="M33 55c1 16 9 22 18 22s17-6 18-22c-4 4-8 5-10 4-3-3-13-3-16 0-2 1-6 0-10-4z" fill="#3a1f14"/><path d="M45 63c3 2 9 2 12 0" stroke="#7c3f2b" stroke-width="2" fill="none" stroke-linecap="round"/><path d="M30 40c-2-20 9-27 21-27s23 7 21 27c-12-5-30-5-42 0z" fill="#6c2a1f"/><path d="M29 40c12-6 32-6 44 0v5c-13-5-31-5-44 0z" fill="#8a3a2b"/><path d="M26 92c8-10 42-12 52-1v9H26z" fill="#b6863f"/><path d="M30 92l4 8M39 89l4 11M49 88l3 12M59 88l3 12M69 90l2 10" stroke="#8c6229" stroke-width="2"/>',
  },
  // Grey hair tied up, goggles pushed up, steam-warm light
  engine: {
    back: ['#4d3217', '#140b06'],
    skin: ['#b9784c', '#4b2a19'],
    coat: ['#5c4a2c', '#211a10'],
    under: '<circle cx="51" cy="15" r="9" fill="#7d7468"/>',
    over: '<path d="M31 44c0-17 9-24 20-24s20 7 20 24c-4-8-10-12-20-12s-16 4-20 12z" fill="#8d8478"/><rect x="33" y="27" width="16" height="10" rx="5" fill="#241a12" stroke="#b08b4a" stroke-width="2"/><rect x="53" y="27" width="16" height="10" rx="5" fill="#241a12" stroke="#b08b4a" stroke-width="2"/><path d="M37 31l4-2M57 31l4-2" stroke="#f2d6a0" stroke-width="1.6" stroke-linecap="round"/><path d="M60 55l7 3" stroke="#3c2214" stroke-width="2.4" stroke-linecap="round"/>',
  },
  // Young, big ears, cap too large
  helm: {
    back: ['#5a1812', '#150505'],
    skin: ['#e0a07c', '#6b3022'],
    coat: ['#28323f', '#10151b'],
    under: '<ellipse cx="31" cy="50" rx="5" ry="7" fill="#9c5f48"/><ellipse cx="71" cy="50" rx="5" ry="7" fill="#9c5f48"/>',
    over: '<path d="M32 42c2-5 8-7 19-7s17 2 19 7l-2 3c-10-4-24-4-34 0z" fill="#5a3a26"/><path d="M24 31c4-14 15-17 27-17s24 3 27 17c-6 4-12 5-27 5s-21-1-27-5z" fill="#1e2733"/><path d="M30 33c10 5 32 5 42 0l-1 7c-11-4-29-4-40 0z" fill="#11171f"/><circle cx="51" cy="31" r="3.2" fill="#c79a4a"/>',
  },
  // Against a pale bridge window, collar up
  ravn: {
    back: ['#5d7480', '#1b2830'],
    skin: ['#a9a7a0', '#2c3236'],
    coat: ['#1a2127', '#090c0f'],
    under: '',
    over: '<path d="M33 46c1-6 3-9 6-10h24c3 1 5 4 6 10l-3-4H36z" fill="#c9cdcc"/><path d="M24 32c5-13 15-16 27-16s22 3 27 16c-7 5-13 6-27 6s-20-1-27-6z" fill="#0d1216"/><path d="M31 35c10 5 30 5 40 0l1 6c-12-4-30-4-42 0z" fill="#06090b"/><path d="M46 27l5-4 5 4-5 3z" fill="#d5b25e"/><path d="M26 100c0-14 5-24 14-28l11 12 11-12c9 4 14 14 14 28z" fill="#0c1014"/><path d="M40 70l-7-4c-3 5-4 12-3 20l14-4zM62 70l7-4c3 5 4 12 3 20l-14-4z" fill="#1d262d"/>',
  },
};
export function face(id: CrewId | 'ravn', hurt = false) {
  const q = L[id],
    n = `f-${id}`,
    eye = id === 'ravn' ? 49 : 50;
  return `<svg class="face" viewBox="0 0 100 100" aria-hidden="true"><defs><radialGradient id="${n}b" cx=".25" cy=".3" r=".9"><stop offset="0" stop-color="${q.back[0]}"/><stop offset="1" stop-color="${q.back[1]}"/></radialGradient><linearGradient id="${n}s" x1="0" x2="1" y1=".2" y2=".7"><stop offset=".25" stop-color="${q.skin[0]}"/><stop offset="1" stop-color="${q.skin[1]}"/></linearGradient><linearGradient id="${n}c" x1="0" x2="1"><stop offset="0" stop-color="${q.coat[0]}"/><stop offset="1" stop-color="${q.coat[1]}"/></linearGradient></defs>
  <rect width="100" height="100" fill="url(#${n}b)"/>${q.under}<path d="M42 62h18v18H42z" fill="${q.skin[1]}"/><path d="M12 100c1-16 12-22 27-25 7 6 17 6 24 0 15 3 26 9 27 25z" fill="url(#${n}c)"/>
  <path d="M33 44c0-15 8-20 18-20s18 5 18 20c0 17-7 29-18 29S33 61 33 44z" fill="url(#${n}s)"/>
  <path d="M39 ${eye - 5}c2-2 6-2 8 0M55 ${eye - 5}c2-2 6-2 8 0" stroke="#1a0f0b" stroke-width="1.8" fill="none" stroke-linecap="round" opacity=".8"/><circle cx="43.500" cy="${eye}" r="1.900" fill="#120a08"/><circle cx="58.500" cy="${eye}" r="1.900" fill="#120a08"/><path d="M51 ${eye + 1}l-2.500 8h4" stroke="${q.skin[1]}" stroke-width="1.700" fill="none" stroke-linejoin="round"/>${id === 'torpedo' ? '' : `<path d="M46 65c3 1.600 7 1.600 10 0" stroke="#3a1a12" stroke-width="1.900" fill="none" stroke-linecap="round" opacity=".8"/>`}${q.over}${hurt ? '<path d="M31 36c12-7 28-7 40 0v7c-12-6-28-6-40 0z" fill="#e6dcc6"/><path d="M58 33l8 7" stroke="#b3281b" stroke-width="3" opacity=".7"/>' : ''}</svg>`;
}
