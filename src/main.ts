import '@fontsource/sofia-sans-condensed/latin-500.css';
import '@fontsource/sofia-sans-condensed/latin-600.css';
import '@fontsource/sofia-sans-condensed/latin-700.css';
import '@fontsource/spectral/latin-400.css';
import '@fontsource/spectral/latin-400-italic.css';
import '@fontsource/spectral/latin-600.css';
import './style.css';
import { Stage, type View } from './render/stage.ts';
import { bearing, clamp, clock, degrees, lerp, wind, wrap } from './sim/math.ts';
import { MISSIONS, missionById, patrol } from './sim/missions.ts';
import { Sea } from './sim/sea.ts';
import { LONG, Skip, haste, unsafe } from './sim/skip.ts';
import { LEVELS, type Event, type LevelId, type Mission } from './sim/types.ts';
import { CREW, SPEAKER, WATER_LINES, level as grade, ravn, skill, talk, type CrewId, type Said } from './sim/crew.ts';
import { tricks } from './sim/rival.ts';
import {
  KINDS,
  LEGS,
  WATERS,
  fit,
  leg,
  meets,
  newTour,
  places,
  rank,
  rest as restDay,
  settle,
  tons,
  worn,
  type Place,
} from './sim/tour.ts';
import { DT, NAMES, SCOPE, World, far } from './sim/world.ts';
import { moments, verdict, type Moment } from './ui/after.ts';
import { Audio } from './ui/audio.ts';
import { onReturn } from './ui/back.ts';
import { AMBER, BONE, Chart, RED, TEAL } from './ui/chart.ts';
import { Coach } from './ui/coach.ts';
import { face } from './ui/faces.ts';
import { Gauge, Strip } from './ui/gauge.ts';
import { ICONS } from './ui/icons.ts';
import { passage } from './ui/passage.ts';
import { load, store } from './ui/save.ts';

const $ = <T extends HTMLElement>(q: string, at: ParentNode = document) => at.querySelector(q) as T,
  esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
const save = load(),
  audio = new Audio(),
  ui = $('#ui'),
  view = $<HTMLCanvasElement>('#view'),
  touch = matchMedia('(pointer: coarse)').matches;
const GEARS = ['Stop', 'Slow', 'Half', 'Full'],
  RATES = [1, 4, 8];
type Screen = 'tour' | 'title' | 'missions' | 'brief' | 'game' | 'after';
let screen: Screen = 'title',
  stage: Stage,
  w: World,
  mission: Mission = MISSIONS[0],
  coach = new Coach(false, touch),
  mode: View = 'room',
  before: View = 'room',
  rate = 0,
  quick = 0, // time running faster by itself
  quickOff = false,
  hinted = false,
  skip: Skip | null = null, // time jumping ahead because the player asked
  pinged = -99,
  busyT = 0,
  order = '',
  askT = -99,
  calmed = -99,
  paused = false,
  now = 0,
  acc = 0,
  seen = 0,
  wantScope = false,
  followT = 0,
  markT = 0,
  aimed = 0,
  lastFrame = 0,
  endT = 0,
  playing = false,
  mapT = 0,
  hold = 0,
  place: Place | null = null, // where the long patrol is now
  settled = false,
  told2: string[] = []; // what changed at the last stop
const keys = new Set<string>();

// --- The page
ui.innerHTML = `
<div class="hud" hidden>
  <div class="over">
    <div class="top">
      <button class="pill time" data-do="time" aria-label="Time speed"><b>×1</b><span class="clock">0:00</span></button>
      <button class="round" data-do="pause" aria-label="Pause">${ICONS.pause}</button>
    </div>
    <div class="lens" hidden><svg viewBox="-100 -100 200 200"><defs><radialGradient id="lg"><stop offset=".86" stop-color="#000" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity=".85"/></radialGradient></defs>
      <path fill-rule="evenodd" fill="#050303" d="M-900-900H900V900H-900zM0-92A92 92 0 1 0 0 92 92 92 0 1 0 0-92z"/><circle r="92" fill="url(#lg)"/>
      <g stroke="#e9e1cc" stroke-opacity=".5" stroke-width=".4"><path d="M-84 0H-9M9 0H84M0-84V-9M0 9V84"/><path class="ticks" d=""/></g><circle class="ring" r="21" fill="none" stroke="#5fd8c8" stroke-width="1" stroke-dasharray="0 100" pathLength="100" transform="rotate(-90)"/></svg><p class="look"></p></div>
    <div class="tabs">
      <button data-view="room">${ICONS.room}<span>Room</span></button><button data-view="outside">${ICONS.outside}<span>Outside</span></button><button data-view="scope">${ICONS.scope}<span>Periscope</span></button>
    </div>
    <button class="skip" data-do="skip" hidden><s></s>${ICONS.skip}<span>Skip ahead</span></button>
    <div class="dread"></div>
  </div>
  <div class="say"><div class="goals"></div><div class="coach" hidden role="status"></div><div class="log" aria-live="polite"></div></div>
  <div class="desk">
    <div class="strip"><canvas aria-label="Listening: every sound by direction"></canvas><span>Listening</span></div>
    <div class="map"><canvas class="depth" aria-label="Depth"></canvas><div class="sheetmap"><canvas class="chart" aria-label="Chart"></canvas><button class="round small" data-do="centre" aria-label="Centre the chart" hidden>${ICONS.centre}</button><div class="read"></div></div></div>
  </div>
  <div class="panel">
    <div class="gear" role="group" aria-label="Speed">${GEARS.map((g, i) => `<button data-gear="${i}">${g}</button>`).join('')}</div>
    <button class="act ping" data-do="ping">${ICONS.ping}<span><b>Ping</b><i>Shows all, gives you away</i></span></button>
    <button class="act fire" data-do="fire">${ICONS.torpedo}<span><b>Fire</b><i></i></span><em></em></button>
    <button class="act decoy" data-do="decoy">${ICONS.decoy}<span><b>Decoy</b><i></i></span></button>
  </div>
</div>
<div class="page"></div>`;
const hud = $('.hud'),
  page = $('.page'),
  chart = new Chart($<HTMLCanvasElement>('.chart')),
  gauge = new Gauge($<HTMLCanvasElement>('.depth')),
  strip = new Strip($<HTMLCanvasElement>('.strip canvas'));
$('.ticks').setAttribute(
  'd',
  Array.from({ length: 17 }, (_, i) => (i === 8 ? '' : `M${(i - 8) * 10}-${i % 2 ? 2 : 4}v${i % 2 ? 4 : 8}`)).join(''),
);

// --- Sizes
let after: Chart | null = null;
function resize() {
  const v = screen === 'game' ? $('.over').getBoundingClientRect() : { left: 0, top: 0, width: innerWidth, height: innerHeight };
  view.style.cssText = `left:${v.left}px;top:${v.top}px;width:${v.width}px;height:${v.height}px`;
  stage?.size(v.width, v.height);
  document.body.classList.toggle('big', save.big);
  if (screen === 'game') {
    const m = $('.sheetmap').getBoundingClientRect(),
      g = $('.depth').parentElement!.getBoundingClientRect(),
      s = $('.strip').getBoundingClientRect();
    chart.size(m.width, m.height, save.big);
    gauge.size($('.depth').getBoundingClientRect().width, g.height);
    strip.size(s.width, s.height);
  }
  if (screen === 'tour') plot();
  if (after) {
    const m = after.canvas.parentElement!.getBoundingClientRect();
    after.size(m.width, m.height, save.big);
    after.fitAll(w);
  }
}
addEventListener('resize', resize);

// --- Pages
const levelPick = (of?: Mission) =>
    `<div class="seg" role="group" aria-label="Difficulty">${(Object.keys(LEVELS) as LevelId[]).map((l) => `<button data-level="${l}" aria-pressed="${l === save.level}">${LEVELS[l].name}</button>`).join('')}</div><p class="note">${LEVELS[save.level].note}${save.level === 'easy' ? ' Your crew also warns you when they hear you.' : ''}${save.level !== 'hard' ? '' : of?.foes.some((f) => f.hard) ? ' This mission also has one more warship than the briefing says.' : of ? '' : ' Two missions have an extra warship.'}</p>`,
  seals = (bits: number, words = false) =>
    `<span class="seals">${[
      [ICONS.done, 'Mission done'],
      [ICONS.unseen, 'Never pinned down'],
      [ICONS.hull, 'Hull above 75%'],
    ]
      .map(
        ([i, t], k) =>
          `<span class="seal${bits & (1 << k) ? ' got' : ''}" title="${t}">${i}${words ? `<small>${t}</small>` : ''}</span>`,
      )
      .join('')}</span>`;
function show(s: Screen, html = '', cls = '') {
  screen = s;
  page.className = `page ${s} ${cls}`;
  page.innerHTML = html;
  page.hidden = !html;
  hud.hidden = s !== 'game';
  document.body.dataset.screen = s;
  after = null;
  page.scrollTop = 0;
  resize();
}
function title() {
  attract();
  const fresh = !Object.keys(save.won).length; // a new player goes straight to the first shot
  show(
    'title',
    `<div class="hero"><h1>Submarine<br>Hunt</h1><p>One boat in dark water. You cannot see them. Listen, work out where they are, and shoot before they hear you.</p>
    <div class="col">${fresh && !save.tour ? '<button class="main" data-do="first">Start</button><button data-do="tour">The long patrol</button><button data-do="missions">Missions</button>' : save.tour?.state === 'sea' ? `<button class="main" data-do="tour">Continue the long patrol</button><button data-do="missions">Missions</button>` : `<button class="main" data-do="tour">The long patrol</button><button data-do="missions">Missions</button>`}<button data-do="options">Settings</button><button data-do="help">How it works</button></div>${full()}</div>`,
  );
}
function missions() {
  const next = MISSIONS.find((m) => !save.won[m.id]?.[save.level])?.id;
  show(
    'missions',
    `<header><button data-do="title">Back</button><h2>Missions</h2><div class="lv">${levelPick()}</div><div class="legend"><span>Three marks to win:</span>${seals(0, true)}</div></header>
    <div class="cards">${MISSIONS.map((m, i) => `<button class="card${m.id === next ? ' next' : ''}" data-mission="${m.id}"><canvas width="360" height="200" data-map="${m.id}"></canvas><span class="n">${i + 1}</span><b>${m.name}</b><i>${m.idea}</i>${seals(save.won[m.id]?.[save.level] ?? 0)}</button>`).join('')}
    <button class="card" data-do="patrol"><canvas width="360" height="200" data-map="patrol-${save.patrols + 1}"></canvas><span class="n">+</span><b>Quick patrol</b><i>New water and new targets every time</i></button></div>`,
  );
  // Each card shows its real piece of sea, drawn one at a time so the page opens at once
  const all = [...page.querySelectorAll<HTMLCanvasElement>('[data-map]')];
  const go = () => {
    const c = all.shift();
    if (!c || !c.isConnected) return;
    thumb(c, missionById(c.dataset.map!));
    setTimeout(go, 0);
  };
  setTimeout(go, 0);
}
/** A small chart of a mission's sea, lit from the north-west. */
function thumb(c: HTMLCanvasElement, m: Mission) {
  const g = c.getContext('2d')!,
    W = 180,
    H = 100,
    sea = new Sea(m.sea),
    k = (m.sea.size * 2) / W,
    d = new Float32Array((W + 1) * (H + 1)),
    im = g.createImageData(W, H),
    storm = m.sea.rain ? 0.75 : 1;
  for (let j = 0; j <= H; j++)
    for (let i = 0; i <= W; i++) d[j * (W + 1) + i] = sea.floor((i - W / 2) * k, (j - H / 2) * k * 1.5);
  for (let j = 0; j < H; j++)
    for (let i = 0; i < W; i++) {
      const q = j * (W + 1) + i,
        v = d[q],
        s = clamp(1 - v / 200, 0, 1),
        l = clamp((d[q + 1] - v + d[q + W + 1] - v) * 0.9, -24, 24),
        e = Math.floor(v / 20) !== Math.floor(d[q + 1] / 20) || Math.floor(v / 20) !== Math.floor(d[q + W + 1] / 20) ? 16 : 0,
        ice = sea.ice((i - W / 2) * k, (j - H / 2) * k * 1.5) > 1 ? 62 : 0;
      im.data.set(
        [
          (12 + s * 74 + l + e + ice * 0.8) * storm,
          (24 + s * 70 + l + e + ice) * storm,
          (31 + s * 52 + l + e + ice * 1.1) * storm,
          255,
        ],
        (j * W + i) * 4,
      );
    }
  const o = document.createElement('canvas');
  o.width = W;
  o.height = H;
  o.getContext('2d')!.putImageData(im, 0, 0);
  g.imageSmoothingQuality = 'high';
  g.drawImage(o, 0, 0, 360, 200);
  const X = (x: number) => (x / k + W / 2) * 2,
    Y = (z: number) => (z / k / 1.5 + H / 2) * 2;
  if (m.report) {
    const r = Math.min(80, (m.report.r / k) * 1.6),
      a = g.createRadialGradient(X(m.report.x), Y(m.report.z), 0, X(m.report.x), Y(m.report.z), r);
    a.addColorStop(0, 'rgba(255,90,69,.55)');
    a.addColorStop(1, 'rgba(255,90,69,0)');
    g.fillStyle = a;
    g.fillRect(0, 0, 360, 200);
  }
  for (const f of m.mines ?? []) {
    g.fillStyle = 'rgba(255,150,120,.9)';
    for (let i = 0; i < 40; i++)
      g.fillRect(X(f.x + (((i * 0.618) % 1) - 0.5) * f.w), Y(f.z + (((i * 0.37) % 1) - 0.5) * f.d), 3, 3);
  }
  g.save();
  g.translate(X(m.you.x), Y(m.you.z));
  g.rotate(m.you.h);
  g.fillStyle = BONE;
  g.beginPath();
  g.ellipse(0, 0, 4, 13, 0, 0, 7);
  g.fill();
  g.restore();
}
function brief(m: Mission) {
  mission = m;
  show(
    'brief',
    `<article><canvas width="360" height="200"></canvas><div class="txt"><h2>${m.name}</h2><h3>${m.idea}</h3>${m.brief.map((p) => `<p>${p}</p>`).join('')}
    <ul>${m.goals.map((g) => `<li>${g.text}</li>`).join('')}</ul><p class="tip">${m.tip}</p>${m.id.startsWith('tour') ? waiting() : levelPick(m)}
    <div class="row"><button class="main" data-do="go">Begin</button>${m.id.startsWith('patrol') ? '<button data-do="patrol">Another patrol</button>' : ''}<button data-do="${m.id.startsWith('tour') ? 'tour' : m.id.startsWith('patrol') ? 'title' : 'missions'}">Back</button></div></div></article>`,
  );
  thumb($('article canvas', page), m);
}
function help() {
  modal(`<h2>How it works</h2>
  <dl><dt style="color:${TEAL}">Teal is what you know</dt><dd>Each sound gives a direction, not a distance. A cloud shows every place it could be. Move across the sound and the cloud shrinks.</dd>
  <dt style="color:${AMBER}">The amber ring is your noise</dt><dd>A warship inside it could hear you. Slow down and it shrinks. Go below the cold line and it shrinks a lot.</dd>
  <dt style="color:${RED}">Red is what they know</dt><dd>You only see it afterwards, on the replay map. They never get to cheat: they know what they heard, saw or found with a ping, and nothing else.</dd></dl>
  <p><b>Listening</b>, the strip above the chart, draws every sound by its direction, newest at the top. The pattern is the beat of the propeller: slow, broad bands are traders, quick, fine ticks are warships. Red dashes are pings, splashes and torpedoes. Tap a sound to choose it.</p>
  <p>A <b>ping</b> is a loud pulse that echoes off everything. You see them all, and they all hear it. Every third ping they hear brings another warship.</p>
  <p><b>Torpedoes</b> run to where the target should be, then listen for it. The number on the button is your chance to hit.</p>
  <p><b>The long patrol</b> links six stops. Damage, torpedoes and tiredness stay with you, and a warship called the Kestrel follows. Its captain learns only from what enemy crews notice: which way you turn, how deep you hide, whether you drop decoys. Do something else, and it is wrong.</p>
  <p><b>Hiding:</b> the cold line, the seabed, wrecks and ice all help. A warship cannot find what is straight below it.</p>
  <p><b>Skip ahead</b> lets up to two minutes pass in a few seconds. It stops at once when something needs you, and says what.</p>
  <h3>Keys</h3><p class="keys"><span><kbd>A</kbd><kbd>D</kbd> turn</span> <span><kbd>W</kbd><kbd>S</kbd> speed</span> <span><kbd>R</kbd><kbd>F</kbd> up and down</span> <span><kbd>Space</kbd> ping</span> <span><kbd>Enter</kbd> fire</span> <span><kbd>Q</kbd> decoy</span> <span><kbd>Tab</kbd> next target</span> <span><kbd>1</kbd><kbd>2</kbd><kbd>3</kbd> views</span> <span><kbd>X</kbd> skip ahead</span> <span><kbd>T</kbd> time</span> <span><kbd>P</kbd> pause</span> <span><kbd>M</kbd> mute</span></p>
  <p>With a mouse or a finger: tap the chart to steer there, tap a cloud to choose it, drag the depth column, drag the view to look around.</p>`);
}
function options() {
  const c = (k: 'calm' | 'noflash' | 'big' | 'hints' | 'quick' | 'muted', t: string) =>
    `<label class="check"><input type="checkbox" data-opt="${k}" ${save[k] ? 'checked' : ''}><span>${t}</span></label>`;
  modal(`<h2>Settings</h2><label class="slide"><span>Volume</span><input type="range" min="0" max="1" step="0.05" value="${save.volume}" data-opt="volume"></label>
  ${c('muted', 'Mute all sound')}${c('calm', 'No camera shake')}${c('noflash', 'Softer flashes')}${c('big', 'Larger writing')}${c('hints', 'Explain new dangers')}${c('quick', 'Speed up quiet stretches')}
  <p class="note">Everything you can hear is also shown: on the direction strip, as arcs around your boat, and in words.</p>`);
}
function modal(html: string, close = 'Close') {
  $('.modal')?.remove();
  const d = document.createElement('div');
  d.className = 'modal';
  d.innerHTML = `<div role="dialog" aria-modal="true">${html}<div class="row"><button class="main" data-do="shut">${close}</button></div></div>`;
  ui.append(d);
  $('.main', d).focus({ preventScroll: true });
  // Say so when there is more to read below
  const box = d.firstElementChild as HTMLElement,
    more = () => $('.row', box).classList.toggle('more', box.scrollTop + box.clientHeight < box.scrollHeight - 12);
  box.addEventListener('scroll', more, { passive: true });
  more();
}
/** The game paused because the player went to another window. */
let away = false;
function pause(on = !paused) {
  if (screen !== 'game' || w.result) return;
  halt();
  away = false;
  paused = on;
  $('.modal')?.remove();
  audio.quiet(on);
  if (on)
    modal(
      `<h2>Paused</h2><p>${mission.name}, ${LEVELS[w.level.id].name}</p>${w.tricks.length && w.boats.some((b) => b.rival) ? `<p class="note">The Kestrel knows: ${w.tricks.map((q) => `${q.saw} ${q.so}`).join(' ')}</p>` : ''}<div class="col"><button data-do="restart">Start again</button><button data-do="options2">Settings</button><button data-do="help2">How it works</button><button data-do="leave">Leave mission</button></div>${full()}`,
      'Resume',
    );
}

/** Some phones have no full screen for pages, so the button is not shown there. */
const full = () =>
  document.fullscreenEnabled
    ? `<button class="quiet full" data-do="full">${document.fullscreenElement ? 'Leave full screen' : 'Full screen'}</button>`
    : '';
document.addEventListener('fullscreenchange', () => {
  const b = $('.full');
  if (b) b.textContent = document.fullscreenElement ? 'Leave full screen' : 'Full screen';
});

// --- The long patrol
let hot = -1;
/** Draws the patrol chart at the size it has on the page. */
function plot() {
  const c = $<HTMLCanvasElement>('.passage canvas', page),
    t = save.tour;
  if (!c || !t) return;
  const b = c.parentElement!.getBoundingClientRect();
  if (b.width < 10) return;
  passage(c, t, b.width, b.height, hot).forEach((p, i) => {
    const e = page.querySelector<HTMLElement>(`.passage [data-place="${i}"]`);
    if (e) e.style.cssText = `left:${p.x}px;top:${p.y}px`;
  });
}
const line = (q: Said) =>
    `<p class="line">${face(q.who)}<span><b>${q.who === 'ravn' ? 'Captain Ravn' : CREW[q.who].name}</b>${esc(q.text)}</span></p>`,
  bar = (name: string, v: number, max: number, text: string, bad = false) =>
    `<div class="bar${bad ? ' bad' : ''}"><span>${name}</span><b>${text}</b><i><u style="width:${clamp(v / max, 0, 1) * 100}%"></u></i></div>`,
  kestrel = () => {
    const t = save.tour!,
      l = t.met || t.leg ? tricks(t.habits) : [];
    return `<div class="kestrel">${face('ravn')}<div><h3>The Kestrel, Captain Ravn</h3><p>${t.leg >= LEGS - 1 ? 'Waiting outside the harbour.' : t.lead <= 0 ? `Right behind you. It will be at the next stop${places(t).some((p) => !meets(t, p)) ? ', unless you go where it cannot follow' : ''}.` : t.met || t.leg < 2 ? `${['', 'One day', 'Two days', 'Three days', 'Four days'][t.lead] ?? 'Far'} behind you.` : 'Took a shorter way, and is ahead of you. Expect it at the next stop.'}</p>${l.length ? `<ul>${l.map((q) => `<li><b>${q.saw}</b> ${q.does} <em>${q.so}</em></li>`).join('')}</ul>` : `<p class="note">${t.leg ? 'Nothing learned about you yet.' : 'Watches what you do when you are attacked, and remembers it.'}</p>`}</div></div>`;
  };
/** On the briefing page: who else is coming. */
function waiting() {
  const t = save.tour;
  if (!t || !place) return '';
  return meets(t, place) ? kestrel() : '';
}
function tourPage() {
  const t = save.tour;
  attract();
  hot = -1;
  if (!t) {
    show(
      'tour',
      `<div class="setout"><div class="txt"><h2>The long patrol</h2><p>Six stops, from our harbour to the one where we are wanted. You choose the way. Damage, torpedoes and tired eyes come with you.</p><p>Behind you is the Kestrel. Its captain learns how you hide and how you run, so do not do the same thing twice.</p>${levelPick()}<p class="note">It takes about an hour, and is saved at every stop. ${save.level === 'hard' ? 'On Hard, losing the boat ends the patrol.' : 'If the boat is lost, you try that stop again.'}${save.homes ? ` You have come home ${save.homes === 1 ? 'once' : `${save.homes} times`}. Most sunk: ${save.best.toLocaleString('en')} tons.` : ''}</p><div class="row"><button class="main" data-do="setout">Set out</button><button data-do="title">Back</button></div></div>
      <div class="crew">${
        save.tour === null
          ? newTour(1, 'easy')
              .crew.map(
                (c) =>
                  `<div class="mate">${face(c.id)}<div><b>${CREW[c.id].full}</b><span>${CREW[c.id].job}</span><p>${CREW[c.id].skill[0]}</p></div></div>`,
              )
              .join('')
          : ''
      }</div></div>`,
      'start',
    );
    return;
  }
  const over = t.state !== 'sea',
    l = over ? [] : places(t),
    last = t.log[t.log.length - 1] ?? null,
    said = over ? [] : talk({ ...t, last, met: t.met }),
    crew = t.crew
      .map((c) => {
        const g = grade(c);
        return `<div class="mate${c.hurt ? ' hurt' : ''}">${face(c.id, !!c.hurt)}<div><b>${CREW[c.id].full}</b><span>${CREW[c.id].job}<i class="pips" aria-label="Skill ${g} of 3">${[1, 2, 3].map((k) => `<u class="${k <= g ? 'on' : ''}"></u>`).join('')}</i></span><p>${c.hurt ? `Hurt. Back in ${c.hurt === 1 ? 'one stop' : `${c.hurt} stops`}, or sooner with sleep.` : CREW[c.id].skill[skill(c) - 1]}</p></div></div>`;
      })
      .join('');
  const sea = `<div class="passage"><canvas aria-label="The patrol chart"></canvas>${l.map((_, i) => `<button class="pin" data-place="${i}" aria-label="${KINDS[l[i].kind].name}"></button>`).join('')}</div>`;
  if (over) {
    const home = t.state === 'home';
    show(
      'tour',
      `<header><h2>${home ? 'Home' : 'The patrol is over'}</h2></header><div class="planroom">${sea}
      <section class="end"><p class="verdict">${home ? rank(t) : 'The boat did not come back. The crew did: a trawler found the raft at dawn.'}</p>
      <div class="sums"><p><b>${tons(t).toLocaleString('en')}</b> tons sunk</p><p><b>${t.log.reduce((a, s) => a + s.sunk, 0)}</b> ships</p><p><b>${t.day}</b> days</p></div>
      ${home ? `${line({ who: 'sound', text: 'The whale came right up to the harbour wall. It stayed a minute, and then it went back out.' })}${line({ who: 'helm', text: 'I did not run out of chart.' })}${line({ who: 'ravn', text: t.sank ? 'We are all in the boats, and the water is cold. Well sailed.' : 'There will be another winter. Well sailed.' })}` : ''}
      <div class="row"><button class="main" data-do="wipe">New patrol</button><button data-do="title">Title</button></div></section></div>`,
      'done',
    );
    return;
  }
  const tired = worn(t);
  show(
    'tour',
    `<header><button data-do="title">Back</button><h2>${t.leg ? 'Where next?' : 'Leaving harbour'}</h2><p>Day ${t.day}. Stop ${t.leg + 1} of ${LEGS}. ${LEVELS[t.level].name}.</p></header>
    <div class="planroom">${sea}
    <section class="ways">${l
      .map(
        (p, i) =>
          `<button class="choice" data-place="${i}"><span class="n">${i + 1}</span><b>${KINDS[p.kind].name}</b><span class="does">${KINDS[p.kind].does}</span><span class="wat"><b>${WATERS[p.water].name}.</b> ${WATERS[p.water].text}</span><span class="gain">${KINDS[p.kind].gain}</span>${meets(t, p) ? '<span class="warn">The Kestrel will be there</span>' : ''}</button>`,
      )
      .join('')}</section>
    <section class="side"><div class="chat">${said.map(line).join('')}</div>
      <div class="bars">${bar('Hull', t.hull, 100, `${t.hull}%`, t.hull < 50)}${bar('Crew', 100 - t.tired, 100, t.tired < 30 ? 'Fresh' : t.tired < 55 ? 'Steady' : tired < 0.5 ? 'Tired' : 'Worn out', tired > 0)}${bar('Torpedoes', t.torps, 10, String(t.torps), t.torps < 3)}${bar('Decoys', t.decoys, 5, String(t.decoys))}</div>
      ${tired ? '<p class="note">A tired crew hears less and loads more slowly.</p>' : ''}
      ${t.leg ? `<div class="rest"><button data-do="sleep"><b>Lie still and sleep</b><i>The crew rests. The Kestrel gains a day.</i></button><button data-do="mend"${t.hull >= 100 ? ' disabled' : ''}><b>Lie still and mend</b><i>${t.hull >= 100 ? 'Nothing to mend.' : 'Hull repairs. The Kestrel gains a day.'}</i></button></div>` : ''}
      ${kestrel()}<div class="crew">${crew}</div><button class="quiet" data-do="giveup">End this patrol</button></section></div>`,
  );
}
function lie(what: 'sleep' | 'mend') {
  if (!save.tour) return;
  restDay(save.tour, what);
  store(save);
  audio.play('creak', 0.2);
  tourPage();
}
function choose(i: number) {
  const t = save.tour,
    p = t && places(t)[i];
  if (!t || !p) return;
  place = p;
  brief(leg(t, p));
}

// --- Starting and ending
let attractW: World | null = null;
function attract() {
  attractW = new World(missionById('first-shot'), 'easy', 4);
  attractW.setGear(1);
  attractW.setDepth(46);
  w = attractW;
  seen = 0;
  rate = 0;
  mode = 'outside';
  stage.setWorld(w);
  stage.deep.dist = 74;
  stage.deep.pitch = 0.02;
  stage.deep.life.call(0.5);
}
function begin(m: Mission, seed = 1 + Math.floor(Math.random() * 9999)) {
  mission = m;
  attractW = null;
  const t = onTour(m);
  settled = false;
  w = t ? new World(m, t.level, seed, fit(t)) : new World(m, save.level, seed);
  coach = new Coach(!!m.teach, touch);
  seen = rate = 0;
  quick = 0;
  quickOff = false;
  skip = null;
  pinged = -99;
  busyT = 12;
  order = '';
  askT = -99;
  acc = 0;
  now = 0;
  paused = false;
  wantScope = false;
  followT = 0;
  mode = before = 'room';
  markT = 0;
  hold = 0;
  if (m.id.startsWith('patrol')) {
    save.patrols = Math.max(save.patrols, +m.id.slice(7));
    store(save);
  }
  stage.setWorld(w);
  stage.deep.yaw = w.you.h + 2.3;
  stage.deep.pitch = 0.12;
  stage.deep.dist = 78;
  stage.deep.life.call(0.8);
  stage.deep.soft = save.noflash;
  $('.log').innerHTML = '';
  lines = [];
  dread = 0;
  eta.clear();
  show('game');
  chart.setWorld(w);
  strip.clear();
  setView('room');
  if (m.id === 'cold-water')
    coach.once(
      'dive',
      'Dive below the dashed line marked Cold: tap that deep on the column beside the chart. Then choose a speed.',
      now + 6,
      'depth',
    );
  refresh();
  resizeSoon(); // the controls have their words now, and may have grown
  if (t && place) {
    const q = WATER_LINES[place.water];
    later = [{ at: now + 5, ...q }];
    if (meets(t, place)) later.push({ at: now + 14, who: 'ravn', text: ravn(t.met, place.kind === 'gate', w.tricks, t.burned) });
  } else later = [];
}
/** Lines that wait for a quiet moment. */
let later: (Said & { at: number })[] = [];
const onTour = (m: Mission) => (m.id.startsWith('tour') ? save.tour : null);
/** Saves a win at once, in case the page is closed before the replay. */
function keep() {
  const tour = onTour(mission);
  if (tour) {
    if (!settled && w.result && place) {
      settled = true;
      told2 = settle(tour, place, w);
      if (tour.state === 'home') {
        save.homes++;
        save.best = Math.max(save.best, tons(tour));
      }
      store(save);
    }
    return w.seals().reduce((a, b, i) => a | (b ? 1 << i : 0), 0);
  }
  const bits = w.seals().reduce((a, b, i) => a | (b ? 1 << i : 0), 0);
  if (w.result?.won) {
    const o = (save.won[mission.id] ??= {});
    o[save.level] = (o[save.level] ?? 0) | bits;
    store(save);
  }
  return bits;
}
function finish() {
  const won = !!w.result?.won,
    bits = keep(),
    tour = onTour(mission);
  const list = (tale = moments(w)),
    i = MISSIONS.findIndex((m) => m.id === mission.id),
    next = won && i >= 0 && i < MISSIONS.length - 1,
    end = w.frames[w.frames.length - 1].t;
  show(
    'after',
    `<section class="story"><h2>${tour?.state === 'home' ? 'Home' : won ? 'Mission complete' : w.you.sunk ? 'Boat lost' : 'Mission failed'}</h2><p class="verdict">${esc(verdict(w))}</p>
    <div class="result">${seals(bits, true)}<span>${w.fired ? `${w.hits} of ${w.fired} torpedoes hit` : 'No torpedoes fired'}<br>${clock(w.t)} at sea, hull ${Math.round(w.you.hull)}%</span></div>
    ${tour && told2.length ? `<ul class="news">${told2.map((q) => `<li>${esc(q)}</li>`).join('')}</ul>` : ''}<h3>How it happened</h3><ol>${list.map((m, k) => `<li><button data-t="${m.t}" class="${m.tone}" data-k="${k}"><time>${clock(m.t)}</time><span>${esc(m.text)}${m.why ? `<i>${esc(m.why)}</i>` : ''}</span></button></li>`).join('')}</ol>
    <div class="row">${tour ? (w.you.sunk ? (tour.state === 'lost' ? '<button class="main" data-do="tour">The end of the patrol</button>' : '<button class="main" data-do="again">Try again</button><button data-do="tour">Back to the chart</button>') : `<button class="main" data-do="tour">${tour.state === 'home' ? 'Come home' : 'Back to the chart'}</button>`) : `${next ? `<button class="main" data-mission="${MISSIONS[i + 1].id}">Next: ${MISSIONS[i + 1].name}</button><button data-do="retry">Again</button>` : `<button class="main" data-do="retry">Try again</button>`}<button data-do="${i < 0 ? 'title' : 'missions'}">${i < 0 ? 'Title' : 'Missions'}</button>`}</div></section>
    <section class="replay"><div class="stagemap"><canvas></canvas><p class="key"><span style="color:${TEAL}">What you knew</span><span style="color:${RED}">What they thought</span><span style="color:${AMBER}">Your noise</span></p></div><p class="tale" aria-live="polite"></p>
    <div class="scrub"><button class="round" data-do="play" aria-label="Play">${ICONS.play}</button><input type="range" min="0" max="${end}" step="0.5" value="0" aria-label="Time"><output>0:00</output></div></section>`,
  );
  after = new Chart($<HTMLCanvasElement>('.stagemap canvas'));
  after.setWorld(w);
  mapT = 0;
  told = -2;
  rest = 0;
  playing = true;
  resize();
}
/** The replay stops for a moment at each thing that mattered, and says what it was. */
let tale: Moment[] = [],
  told = -1,
  rest = 0;

// --- Orders from the player
function setView(v: View) {
  if (v !== 'scope') {
    wantScope = false;
    w.scope = false;
  }
  if (v === 'scope') {
    if (w.sea.ice(w.you.x, w.you.z) >= 1) return note('There is ice above you. Find open water first.', 'amber');
    if (!w.canScope) {
      // Coming up is a risk, so it takes a second tap
      if (w.you.depth > SCOPE + 12 && !wantScope && now - askT > 6) {
        askT = now;
        note(
          `Near the surface you are easier to hear and see. Tap again to come up from ${Math.round(w.you.depth)} to ${SCOPE} metres.`,
          'amber',
          6,
        );
        return tabs();
      }
      askT = -99;
      wantScope = true;
      w.setDepth(SCOPE);
      if (w.gear > 2) w.setGear(1);
      note(w.you.depth > SCOPE + 2 ? 'Coming up to periscope depth.' : 'Slowing down to raise the periscope.', 'bone');
      if (mode === 'scope') v = 'room';
      else return tabs();
    } else {
      wantScope = false;
      w.scope = true;
      const c = w.contacts.get(chart.picked);
      if (mode !== 'scope') {
        stage.surface.yaw = c ? c.b : w.you.h;
        stage.surface.zoom = 1.4;
        stage.surface.pitch = 0;
      }
      audio.play('scope');
    }
  }
  stage.deep.follow = 0;
  followT = 0;
  const change = mode !== v;
  mode = v;
  if (change) resizeSoon();
  tabs();
}
let soon = 0;
const resizeSoon = () => {
  hud.dataset.view = mode;
  cancelAnimationFrame(soon);
  soon = requestAnimationFrame(resize);
};
function tabs() {
  hud.dataset.view = mode;
  for (const b of hud.querySelectorAll<HTMLElement>('[data-view]')) {
    b.setAttribute('aria-pressed', String(b.dataset.view === mode));
    b.classList.toggle('wait', b.dataset.view === 'scope' && wantScope);
  }
  $('.lens').hidden = mode !== 'scope';
  put('.tabs [data-view=scope] span', now - askT < 6 ? 'Come up?' : 'Periscope');
}
function gear(g: number) {
  halt();
  if (g === w.gear) return;
  w.setGear(g);
  audio.play('lever');
}
function fire() {
  halt();
  const c = w.contacts.get(chart.picked);
  if (!c)
    return note(w.contacts.size ? 'Choose a target on the chart first.' : 'Nothing to shoot at yet. Keep listening.', 'amber');
  const n = w.torps.length,
    a = w.aim(c);
  if (!w.fire(c.id)) return note(w.left ? 'The tubes are still loading.' : 'No torpedoes left.', 'amber');
  const k = w.torps[n];
  if (k) eta.set(k.id, w.t + a.time);
  if (k && mode !== 'scope') {
    before = mode;
    mode = 'outside';
    stage.deep.follow = k.id;
    followT = 0;
    tabs();
    resizeSoon();
  }
}
/** Lets up to two minutes at sea pass in a few seconds. It ends by itself when something needs the player. */
function jump() {
  if (skip) return halt();
  const no = unsafe(w);
  if (no) return note(no, 'amber');
  if (w.result || paused || $('.skip').hidden) return;
  if (!save.skipped) {
    save.skipped = true;
    store(save);
  }
  coach.hush('skip');
  if (stage.deep.follow) setView(before === 'scope' ? 'room' : before);
  skip = new Skip(w, chart.picked, eta, pinged);
  refresh();
}
function halt(why = '') {
  if (!skip) return;
  pinged = skip.pingAt;
  skip = null;
  acc = 0;
  busyT = Math.max(busyT, now + 4);
  if (why) note(why, 'bone', 5, 'skip');
  refresh();
}
const act: Record<string, () => void> = {
  skip: jump,
  title,
  missions,
  options,
  help,
  patrol: () =>
    brief(patrol(save.patrols + 1 + (mission.id === `patrol-${save.patrols + 1}` ? 1 + Math.floor(Math.random() * 900) : 0))),
  go: () => begin(mission),
  full: () =>
    void (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen()).catch(() => {}),
  tour: () => tourPage(),
  setout: () => {
    save.tour = newTour(1 + Math.floor(Math.random() * 99999), save.level);
    store(save);
    tourPage();
  },
  sleep: () => lie('sleep'),
  mend: () => lie('mend'),
  giveup: () =>
    modal(
      '<h2>End this patrol?</h2><p>The track on the chart is wiped, and the next patrol starts in the harbour.</p><div class="col"><button data-do="wipe">End it</button></div>',
      'Keep going',
    ),
  wipe: () => {
    $('.modal')?.remove();
    save.tour = null;
    store(save);
    tourPage();
  },
  again: () => {
    if (save.tour) save.tour.tries++;
    begin(mission);
  },
  first: () => begin(MISSIONS[0]),
  retry: () => begin(mission),
  shut: () => {
    // Closing Settings or help goes back to the pause menu, not straight into the sea
    const sub = paused && !$('.modal [data-do=leave]');
    $('.modal')?.remove();
    if (paused) pause(sub);
  },
  restart: () => {
    audio.quiet(false);
    $('.modal')?.remove();
    begin(mission);
  },
  leave: () => {
    audio.quiet(false);
    paused = false;
    $('.modal')?.remove();
    if (mission.id.startsWith('patrol')) title();
    else if (onTour(mission)) tourPage();
    else {
      attract();
      missions();
    }
  },
  options2: options,
  help2: help,
  pause: () => pause(),
  time: () => {
    halt();
    if (quick) {
      quick = 0;
      quickOff = true;
      note('Time stays at normal speed for the rest of this mission, unless you tap here again.', 'bone');
    } else rate = (rate + 1) % RATES.length;
    refresh();
  },
  ping: () => {
    halt();
    if (!w.ping()) note('The sonar needs a few seconds before it can ping again.', 'amber');
  },
  fire,
  decoy: () => {
    halt();
    if (!w.dropDecoy()) note('No decoys left.', 'amber');
  },
  centre: () => (chart.auto = true),
  play: () => {
    playing = !playing;
    if (playing && mapT >= w.frames[w.frames.length - 1].t) {
      mapT = 0;
      told = -2;
    }
  },
};
ui.addEventListener('click', (e) => {
  const b = (e.target as HTMLElement).closest<HTMLElement>('button');
  if (!b) return;
  audio.start();
  const d = b.dataset;
  if (d.gear === undefined && d.do !== 'fire') audio.play('tick');
  if (d.view) setView(d.view as View);
  else if (d.gear) gear(+d.gear);
  else if (d.level) {
    save.level = d.level as LevelId;
    store(save);
    if (screen === 'missions') missions();
    else if (screen === 'tour') tourPage();
    else brief(mission);
  } else if (d.place) choose(+d.place);
  else if (d.mission) {
    if (screen === 'after') attract();
    brief(missionById(d.mission));
  } else if (d.t) {
    // Stop on this moment first, even when others follow at once
    mapT = Math.max(0, +d.t);
    told = +d.k! - 1;
    rest = 0;
    playing = true;
  } else if (d.do) act[d.do]?.();
  if (screen === 'game') {
    b.blur();
    refresh();
  }
});
// Pointing at a choice marks it on the chart
for (const ev of ['pointerover', 'focusin'])
  ui.addEventListener(ev, (e) => {
    if (screen !== 'tour') return;
    const b = (e.target as HTMLElement).closest<HTMLElement>('[data-place]'),
      i = b ? +b.dataset.place! : hot;
    if (i === hot) return;
    hot = i;
    for (const q of page.querySelectorAll<HTMLElement>('.choice')) q.classList.toggle('hot', +q.dataset.place! === hot);
    plot();
  });
ui.addEventListener('input', (e) => {
  const t = e.target as HTMLInputElement,
    o = t.dataset.opt;
  if (o === 'volume') save.volume = +t.value;
  else if (o) (save as unknown as Record<string, boolean>)[o] = t.checked;
  else if (t.closest('.scrub')) {
    mapT = +t.value;
    playing = false;
    return;
  } else return;
  audio.start();
  audio.level(save.volume, save.muted);
  store(save);
  if (o === 'big') resize();
  else if (o === 'volume') audio.play('contact');
});
addEventListener('keydown', (e) => {
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  const k = e.key.toLowerCase();
  if (k === 'm') {
    save.muted = !save.muted;
    audio.level(save.volume, save.muted);
    store(save);
    if (screen === 'game') note(save.muted ? 'Sound off.' : 'Sound on.', 'bone');
    return;
  }
  if ($('.modal')) {
    if (k === 'escape' || k === 'p') act.shut();
    return;
  }
  if (screen !== 'game') {
    if (k === 'escape' && screen !== 'title') title();
    return;
  }
  audio.start();
  if (!e.repeat) keys.add(k);
  if ([' ', 'tab', 'enter', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright'].includes(k)) e.preventDefault();
  if (e.repeat && !['r', 'f'].includes(k)) return;
  if (k === 'w' || k === 'arrowup') gear(Math.min(3, w.gear + 1));
  else if (k === 's' || k === 'arrowdown') gear(Math.max(0, w.gear - 1));
  else if (k === 'r') w.setDepth(Math.max(SCOPE, w.you.wantD - 5));
  else if (k === 'f') w.setDepth(Math.min(w.you.wantD, 240) + 5);
  else if (k === ' ') act.ping();
  else if (k === 'enter') fire();
  else if (k === 'q') act.decoy();
  else if (k === 't') act.time();
  else if (k === 'x') jump();
  else if (k === 'p' || k === 'escape') $('.modal') ? act.shut() : pause();
  else if (k === '1') setView('room');
  else if (k === '2') setView('outside');
  else if (k === '3') setView('scope');
  else if (k === 'tab') {
    const l = [...w.contacts.keys()];
    chart.picked = l[(l.indexOf(chart.picked) + 1) % l.length] ?? 0;
  }
  refresh();
});
addEventListener('keyup', (e) => keys.delete(e.key.toLowerCase()));
const leave = () => {
  if (screen !== 'game' || paused || w.result) return;
  pause(true);
  away = true;
};
addEventListener('blur', () => {
  keys.clear();
  leave();
});
onReturn(
  () => away && paused && !!$('.modal [data-do=leave]'),
  () => pause(false),
);
document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    leave();
    audio.quiet(true);
  } else {
    lastFrame = 0;
    if (!paused) audio.quiet(false);
  }
});

// --- Fingers and mouse
function drag(
  el: HTMLElement,
  on: {
    move?: (dx: number, dy: number, e: PointerEvent) => void;
    tap?: (x: number, y: number) => void;
    pinch?: (f: number, x: number, y: number) => void;
    down?: (e: PointerEvent) => void;
  },
) {
  const p = new Map<number, { x: number; y: number }>();
  let far = 0,
    gap = 0;
  el.addEventListener('pointerdown', (e) => {
    audio.start();
    // Buttons lie on top of the picture: a press on one of them is not a drag
    if ((e.target as HTMLElement).closest('button')) return;
    el.setPointerCapture(e.pointerId);
    p.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (p.size === 1) far = 0;
    else far = 99;
    gap = 0;
    on.down?.(e);
  });
  el.addEventListener('pointermove', (e) => {
    const q = p.get(e.pointerId);
    if (!q) return;
    const dx = e.clientX - q.x,
      dy = e.clientY - q.y;
    q.x = e.clientX;
    q.y = e.clientY;
    far += Math.hypot(dx, dy);
    if (p.size === 2 && on.pinch) {
      const [a, b] = [...p.values()],
        g = Math.hypot(a.x - b.x, a.y - b.y),
        r = el.getBoundingClientRect();
      if (gap) on.pinch(gap / g, (a.x + b.x) / 2 - r.left, (a.y + b.y) / 2 - r.top);
      gap = g;
    } else if (p.size === 1 && far > 7) on.move?.(dx, dy, e);
  });
  const up = (e: PointerEvent) => {
    if (!p.delete(e.pointerId) || p.size) return;
    if (far <= 7 && e.type === 'pointerup') {
      const r = el.getBoundingClientRect();
      on.tap?.(e.clientX - r.left, e.clientY - r.top);
    }
  };
  el.addEventListener('pointerup', up);
  el.addEventListener('pointercancel', up);
}
drag(chart.canvas, {
  move: (dx, dy) => chart.pan(dx, dy),
  pinch: (f, x, y) => chart.zoom(f, x, y),
  tap: (x, y) => {
    const c = chart.at(x, y, w);
    const q = w.contacts.get(c);
    // A raft is somewhere to go, so one tap is enough
    if (q && w.friend(q)) {
      chart.picked = c;
      halt();
      w.steerTo(q.belief.mx, q.belief.mz);
      audio.play('tick');
      note(w.gear === 0 ? 'Course set. Choose a speed to move.' : 'Steering for it.', 'amber');
    } else if (c && c !== chart.picked) chart.picked = c;
    else {
      const p = chart.world2(x, y);
      halt();
      w.steerTo(p.x, p.z);
      audio.play('tick');
      if (w.gear === 0) note('Course set. The boat only turns while it is moving, so choose a speed.', 'amber');
    }
    refresh();
  },
});
chart.canvas.addEventListener(
  'wheel',
  (e) => {
    e.preventDefault();
    chart.zoom(Math.exp(e.deltaY * 0.0012), e.offsetX, e.offsetY);
  },
  { passive: false },
);
const depthTo = (e: PointerEvent) => {
  const d = gauge.depth(e.clientY - gauge.canvas.getBoundingClientRect().top),
    L = w.sea.layerAt(w.you.x, w.you.z),
    s = d < 22 ? SCOPE : L && Math.abs(d - L) < 7 ? L + 12 : Math.round(d / 5) * 5;
  halt();
  w.setDepth(s);
};
drag(gauge.canvas, { down: depthTo, move: (_x, _y, e) => depthTo(e) });
drag($('.over'), {
  tap: () => {
    if (mode === 'scope') stage.surface.zoom = stage.surface.zoom > 2 ? 1.4 : 4;
  },
  pinch: (f) => {
    if (mode === 'scope') stage.surface.zoom = clamp(stage.surface.zoom / f, 1, 5);
    else stage.deep.dist = clamp(stage.deep.dist * f, 34, 130);
  },
  move: (dx, dy) => {
    const k = 1 / view.clientHeight;
    if (mode === 'scope') {
      const f = (stage.surface.camera.fov * Math.PI) / 180;
      stage.surface.yaw = wrap(stage.surface.yaw - dx * k * f);
      stage.surface.pitch = clamp(stage.surface.pitch + dy * k * f, -0.06, 0.2);
    } else if (mode === 'outside' && !stage.deep.follow) {
      stage.deep.yaw -= dx * k * 3;
      stage.deep.pitch = clamp(stage.deep.pitch + dy * k * 2.4, -0.7, 1.2);
    }
  },
});
$('.over').addEventListener(
  'wheel',
  (e) => {
    e.preventDefault();
    if (mode === 'scope') stage.surface.zoom = clamp(stage.surface.zoom * Math.exp(-e.deltaY * 0.001), 1, 5);
    else stage.deep.dist = clamp(stage.deep.dist * Math.exp(e.deltaY * 0.001), 34, 130);
  },
  { passive: false },
);

$('.strip').addEventListener('click', (e) => {
  const id = strip.near(w, (e as MouseEvent).clientX - $('.strip').getBoundingClientRect().left);
  if (!id) return;
  chart.picked = id;
  audio.play('tick');
  refresh();
});

// --- What the crew says
/** Phones have one line for words, under the picture. Bigger screens have room for a few. */
const slim = matchMedia('(max-width: 760px) and (orientation: portrait), (max-height: 520px) and (orientation: landscape)');
interface Line {
  el: HTMLElement;
  text: string;
  tone: string;
  at: number;
  end: number;
  key: string;
  parts: Map<number, string>;
}
/** Who is talking, on a long patrol. */
let voice: CrewId | 'ravn' | '' = '';
let lines: Line[] = [];
/** Lines with the same key take each other's place, so the crew never says the same thing twice in a row. */
function note(text: string, tone = 'bone', secs = 7, key = '', part?: [number, string], sum?: (p: string[]) => string) {
  const l = $('.log');
  let q = lines.find((o) => (key && o.key === key) || o.text === text);
  if (q) lines = lines.filter((o) => o !== q);
  else {
    q = { el: document.createElement('p'), text, tone, at: now, end: 0, key, parts: new Map() };
    l.append(q.el);
  }
  if (part) {
    q.parts.set(...part);
    const all = [...new Set(q.parts.values())];
    if (q.parts.size > 1 && sum) text = sum(all);
  }
  q.text = text;
  q.tone = tone;
  q.at = now;
  q.end = now + secs;
  q.el.className = tone;
  if (voice) q.el.dataset.who = voice === 'ravn' ? 'Ravn' : CREW[voice].name;
  else delete q.el.dataset.who;
  if (q.el.textContent !== text) q.el.textContent = text;
  lines.push(q);
  if (l.lastElementChild !== q.el) l.append(q.el);
  while (lines.length > 3) lines.shift()!.el.remove();
  words();
}
/** Takes away old lines. On a phone it also picks the one thing worth reading now. */
function words() {
  for (const q of lines) {
    if (now > q.end) q.el.classList.add('old');
    if (now > q.end + 0.7) q.el.remove();
  }
  lines = lines.filter((q) => now <= q.end + 0.7);
  let top: Line | undefined;
  if (slim.matches) {
    const open = lines.filter((q) => now <= q.end),
      warn = open.filter(
        (q) => (q.tone === 'red' || q.tone === 'amber') && now - q.at < 5 && !(coach.text && q.key === 'foeping'),
      );
    // Being found matters more than one more ping
    top =
      open.filter((q) => q.key === 'hurt').pop() ??
      warn.filter((q) => q.key !== 'foeping').pop() ??
      warn[warn.length - 1] ??
      open[open.length - 1];
    // Danger speaks over the guide for a few seconds. Everything else waits for it
    if (coach.text && !warn.length && top?.key !== 'hurt') top = undefined;
  }
  for (const q of lines) q.el.classList.toggle('hush', slim.matches && q !== top);
  const c = $('.coach');
  c.classList.toggle('hush', slim.matches && !!top);
  hud.classList.toggle('talk', !!top || !!coach.text);
}
const URGENT = new Set(['foeping', 'foelaunch', 'splash', 'hurt', 'help', 'contact', 'mine', 'hit', 'sunk', 'miss', 'end']);
function hear(e: Event) {
  const rel =
      e.b === undefined
        ? e.x === undefined
          ? 0
          : wrap(bearing(w.you.x, w.you.z, e.x, e.z ?? 0) - w.you.h)
        : wrap(e.b - w.you.h),
    s = e.size ?? 0.5,
    easy = w.level.id === 'easy';
  if (e.kind === 'foeping' ? s > 0.75 : URGENT.has(e.kind)) {
    busyT = now + (e.kind === 'contact' ? 3 : e.kind === 'foeping' ? 5 : 20);
    quick = 0;
  }
  // Danger brings time back to normal. Pings from far away do not: some warships ping all the time
  if (
    rate &&
    (e.kind === 'foeping' ? s > 0.75 && now - calmed > 40 : URGENT.has(e.kind) && !(e.kind === 'contact' && w.contacts.size > 1))
  ) {
    rate = 0;
    calmed = now;
    refresh();
  }
  const arc = (color: string, text?: string, size = s) => {
    const b = e.b ?? (e.x === undefined ? undefined : bearing(w.you.x, w.you.z, e.x, e.z ?? 0));
    if (b === undefined) return;
    chart.arcs.push({ b, t: now, color, size, text });
    strip.flash(b, color, 6 + size * 24);
  };
  let tone = 'bone',
    say = true,
    key = '';
  voice = onTour(mission) ? (SPEAKER[e.kind] ?? '') : '';
  switch (e.kind) {
    case 'heard':
    case 'fixed':
      if (e.kind === 'fixed' && !coach.on)
        coach.once(
          'fixed',
          'They have found you. Change course now, and depth too. A decoy gives them something else to chase.',
          now,
        );
      say = easy;
      tone = 'red';
      break;
    case 'contact':
      tone = 'teal';
      arc(TEAL, undefined, 0.3);
      audio.play('contact', 0.5, rel);
      if (!chart.picked && e.id && w.contacts.get(e.id)?.kind !== 'raft') chart.picked = e.id;
      say = false;
      if (e.id && /^New/.test(e.text))
        note(e.text, tone, 6, 'new', [e.id, wind(e.b ?? 0)], (p) => `New sounds: ${p.join(', ')}.`);
      else if (matters(e.id)) say = true;
      break;
    case 'classed': {
      const name = w.contacts.get(e.id ?? 0)?.label ?? '';
      note(e.text, 'teal', 6, 'classed', [e.id ?? 0, `${wind(e.b ?? 0)}|${name}`], (p) => {
        // Named together when they lie the same way
        const by = new Map<string, string[]>();
        for (const q of p) {
          const [d, n] = q.split('|');
          by.set(d, [...(by.get(d) ?? []), n]);
        }
        return `${[...by].map(([d, n]) => `${d[0].toUpperCase()}${d.slice(1)}: ${n.join(', ')}`).join('. ')}.`;
      });
      say = false;
      break;
    }
    case 'lost':
      tone = 'teal';
      say = matters(e.id);
      break;
    case 'foelost':
      tone = 'teal';
      break;
    case 'ping':
      tone = 'amber';
      audio.play('ping');
      coach.once('ping', 'They heard that too. Turn now, or they can work out where you will be next.', now);
      break;
    case 'foeping':
      tone = 'red';
      key = 'foeping';
      if (s > 0.5) scare(0.35 + s * 0.4);
      arc(RED, 'Ping');
      audio.play('foeping', s, rel);
      coach.once(
        'foeping',
        'Their ping. An echo from you gives you away. Point your nose or tail at them for a weaker echo, or dive below the cold line.',
        now,
      );
      break;
    case 'launch':
      audio.play('launch');
      stage.room.jolt(0.25);
      break;
    case 'foelaunch':
      tone = 'red';
      scare(1);
      arc(RED, 'Torpedo');
      audio.play('torpedo', 1, rel);
      coach.once('foelaunch', 'A torpedo is coming. Drop a decoy, turn sideways to it, and change depth.', now);
      break;
    case 'help':
      tone = 'red';
      coach.once('help', 'Every third ping they hear brings another warship. One good ping is worth it, many are not.', now);
      break;
    case 'splash':
      tone = 'red';
      key = 'splash';
      scare(1);
      arc(RED, 'Splash', 0.3);
      audio.play('splash', s, rel);
      coach.once('splash', 'Depth charges sink slowly. Turn, change depth and speed up while there is time.', now);
      break;
    case 'blast':
      arc('#ffb36a', undefined, s);
      // What you feel depends on how near it was: far ones rumble, near ones throw the room about
      const near = clamp(1 - (Math.hypot(e.x! - w.you.x, e.z! - w.you.z, (e.depth ?? 8) - w.you.depth) - 40) / 260, 0, 1),
        k = clamp(0.12 + 0.88 * near ** 1.4, 0, 1);
      say = !w.torps.length || near > 0.3;
      key = 'blast';
      if (near > 0.45) {
        tone = 'red';
        scare(1);
      }
      audio.play('blast', k, rel);
      if (near > 0.3) audio.play('creak', near * 0.7);
      stage.room.jolt(k);
      stage.deep.shake = Math.max(stage.deep.shake, k * 0.9);
      if (mode === 'outside') stage.deep.blast(e.x!, e.z!, e.depth ?? 8, 1);
      if (mode === 'scope') stage.surface.blast(e.x!, e.z!, 1, e.depth ?? 8);
      if ((near > 0.45 || mode !== 'room') && s > 0.4 && !save.noflash) flash();
      break;
    case 'sunk':
      tone = 'teal';
      audio.play('break', 1, rel);
      break;
    case 'hit':
      tone = 'teal';
      break;
    case 'hurt':
      tone = 'red';
      key = 'hurt';
      stage.room.jolt(1);
      audio.play('creak', 0.9);
      break;
    case 'creak':
      tone = s > 0.25 ? 'red' : 'bone';
      audio.play('creak', s);
      stage.room.jolt(s * 0.3);
      break;
    case 'mine':
      tone = 'amber';
      arc(AMBER, 'Mine', 0.2);
      audio.play('chain', 0.5, rel);
      break;
    case 'weather':
      tone = 'amber';
      key = 'weather';
      break;
    case 'rival':
      tone = 'amber';
      scare(0.5);
      if (e.id) chart.picked ||= e.id;
      break;
    case 'decoy':
      audio.play('decoy');
      break;
    case 'goal':
      tone = 'teal';
      audio.play('good');
      break;
    case 'end':
      tone = w.result?.won ? 'teal' : 'red';
      audio.play(w.result?.won ? 'good' : 'bad');
      break;
  }
  if (say) note(e.text, tone, key === 'hurt' ? 12 : tone === 'red' ? 8 : 6, key);
  voice = '';
}
/** Worth a word: warships, and the ship you have chosen. */
const matters = (id?: number) => {
  const c = w.contacts.get(id ?? 0);
  return !!c && (c.id === chart.picked || c.kind === 'escort' || c.kind === 'hunter');
};
/** How much the crew can tell they are being hunted, from what they hear. It fades when things go quiet. */
let dread = 0;
const scare = (k: number) => (dread = Math.max(dread, k));
function flash() {
  const o = $('.over');
  o.classList.remove('flash');
  void o.offsetWidth;
  o.classList.add('flash');
}

// --- The controls show the truth
let last = '';
/** north-west becomes NW, where there is little room */
const short = (s: string) =>
  s
    .split('-')
    .map((q) => q[0].toUpperCase())
    .join('');
const put = (q: string, s: string) => {
  const e = $(q, hud);
  if (e.innerHTML !== s) e.innerHTML = s;
};
function refresh() {
  if (screen !== 'game') return;
  const y = w.you,
    c = w.contacts.get(chart.picked) ?? null;
  if (!c && chart.picked) chart.picked = [...w.contacts.values()].find((q) => q.known && q.kind !== 'raft')?.id ?? 0;
  for (const b of hud.querySelectorAll<HTMLElement>('[data-gear]'))
    b.setAttribute('aria-pressed', String(+b.dataset.gear! === w.gear));
  put('.time b', `×${pace()}`);
  $('.time').classList.toggle('on', pace() > 1);
  put('.clock', clock(w.t));
  put('.tabs [data-view=scope] span', now - askT < 6 ? 'Come up?' : 'Periscope');
  const slip = w.plan.goals.map((g, i) => {
    const on = !w.done[i] && w.done.slice(0, i).every(Boolean),
      n =
        g.kind === 'sink' && g.need > 1
          ? ` <em>${w.boats.filter((b) => b.target && b.sunk).length} of ${g.need}</em>`
          : g.kind === 'rescue'
            ? ` <em>${w.saved} of ${g.need}</em>`
            : g.kind === 'reach' || g.kind === 'home'
              ? ` <em>${far(Math.max(0, Math.hypot(g.x - y.x, g.z - y.z) - g.r))}</em>`
              : g.kind === 'slip' && on
                ? ` <em>${w.slipped > 0 ? 'Nobody is on to you' : 'They are still hunting'}</em>`
                : '';
    return `<p class="${w.done[i] ? 'done' : on ? 'on' : ''}">${w.done[i] ? ICONS.done : ''}${g.text}${n}</p>`;
  });
  // How long until your torpedo should arrive
  for (const k of w.torps) {
    const at = eta.get(k.id);
    if (k.mine && at)
      slip.push(`<p class="on">Torpedo <em>${at > w.t + 0.5 ? `${Math.ceil(at - w.t)} s to run` : at > w.t - 12 ? 'any moment now' : 'went past, still searching'}</em></p>`);
  }
  if (w.squall > 0.4)
    slip.push(`<p class="on">${w.plan.sea.ice ? 'The ice is grinding' : 'Rain above'} <em>nobody hears far</em></p>`);
  const raft = w.holding ? undefined : [...w.contacts.values()].find((q) => w.friend(q)),
    off = raft ? Math.hypot(raft.belief.mx - y.x, raft.belief.mz - y.z) : 1e9;
  if (off < 320 && w.plan.goals.some((g, i) => g.kind === 'rescue' && !w.done[i]))
    slip.push(
      `<p class="on hold">${off > 70 ? (y.depth > SCOPE + 2 ? 'Come up as you get close' : 'Go right up to it') : y.depth > SCOPE + 2 ? `Come up to ${SCOPE} m` : 'Now stop'}</p>`,
    );
  if (w.holding) slip.push(`<p class="on hold">Hold still <em>${Math.ceil(20 - w.holding)}</em></p>`);
  put('.goals', slip.join(''));
  const noisy = w.heardAt();
  put(
    '.read',
    `<span><b>${Math.round(y.depth)}</b> m deep</span><span><b>${degrees(y.h)}°</b> ${slim.matches ? short(wind(y.h)) : wind(y.h)}</span><span class="amb">Noise reaches <b>${far(noisy)}</b></span><span class="${y.hull < 40 ? 'bad' : ''}">Hull <b>${Math.max(0, Math.round(y.hull))}%</b></span>`,
  );
  const wait = Math.ceil(8 - (w.t - w.pingAt));
  $('.ping').classList.toggle('off', wait > 0);
  put('.ping i', wait > 0 ? `Ready in ${wait} s` : '<u>Shows all, </u>gives you away');
  $('.decoy').classList.toggle('off', !w.decoysLeft);
  put('.decoy i', w.decoysLeft ? `${w.decoysLeft} left` : 'None left');
  const f = $('.fire'),
    ready = w.ready(),
    help = !!c && w.friend(c),
    a = c && !help && w.aim(c),
    odds = a ? Math.round(a.odds * 100) : 0;
  let s = '';
  if (!w.left) s = w.fired ? 'No torpedoes left' : 'None carried';
  else if (!ready) s = `Loading, ${Math.ceil(Math.min(...w.tubes) - w.t)} s`;
  else if (!c) s = `${w.left} left. No target yet`;
  else if (help) s = `${c.label}. Not a target`;
  else if (a) s = `${c.label}, ${far(a.far)}. ${w.left} left`;
  f.classList.toggle('off', !ready || !c || help);
  f.classList.toggle('good', ready > 0 && odds >= (coach.on ? 75 : 60));
  put('.fire i', s);
  put('.fire em', a && w.left ? `${odds}%<small>chance</small>` : '');
  $('[data-do=centre]').hidden = chart.auto;
  const j = $('.skip');
  j.hidden = !!w.result || mode === 'scope' || (coach.on && (coach.i === 0 || coach.i === 2));
  j.classList.toggle('off', !skip && !!unsafe(w));
  j.classList.toggle('go', !!skip);
  put('.skip span', skip ? 'Stop' : 'Skip ahead');
  $('s', j).style.width = skip ? `${clamp((w.t - skip.from) / LONG, 0, 1) * 100}%` : '0';
  // The guide
  let t = coach.text;
  const k = $('.coach'),
    run = w.torps.find((q) => q.mine && eta.has(q.id));
  if (coach.on && run && t.startsWith('Torpedo away')) {
    const s = Math.ceil(eta.get(run.id)! - w.t);
    t =
      s > 0
        ? `Torpedo away, ${s} seconds to run. Near the end it listens for the ship and steers itself.`
        : 'It should be there by now. It keeps searching until its fuel runs out.';
  }
  if (t !== last) {
    last = t;
    k.hidden = !t;
    k.textContent = t;
    words();
    for (const e of hud.querySelectorAll('.lit')) e.classList.remove('lit');
    const m = { gear: '.gear', chart: '.sheetmap', time: '.time', fire: '.fire', depth: '.depth', skip: '.skip' }[coach.show];
    if (m) $(m, hud).classList.add('lit');
  }
}

// --- Between two steps of the rules, everything is drawn part-way
interface Spot {
  o: { x: number; z: number; depth: number; h?: number };
  x: number;
  z: number;
  d: number;
  h: number;
}
let spots: Spot[] = [];
function remember() {
  spots = [];
  for (const l of [w.boats, w.torps, w.charges] as Spot['o'][][])
    for (const o of l) spots.push({ o, x: o.x, z: o.z, d: o.depth, h: o.h ?? 0 });
}
function between(k: number, draw: () => void) {
  const real = spots.map((s) => ({ x: s.o.x, z: s.o.z, d: s.o.depth, h: s.o.h }));
  for (const s of spots) {
    s.o.x = lerp(s.x, s.o.x, k);
    s.o.z = lerp(s.z, s.o.z, k);
    s.o.depth = lerp(s.d, s.o.depth, k);
    if (s.o.h !== undefined) s.o.h = wrap(s.h + wrap(s.o.h - s.h) * k);
  }
  draw();
  spots.forEach((s, i) => {
    s.o.x = real[i].x;
    s.o.z = real[i].z;
    s.o.depth = real[i].d;
    if (real[i].h !== undefined) s.o.h = real[i].h;
  });
}
let slowT = 0;
/** When each of your torpedoes should reach its target. */
const eta = new Map<number, number>();
chart.eta = eta;
const pace = () => (w.result ? 1 : skip ? haste(w.t - skip.from) : rate ? RATES[rate] : quick || 1);
/** Nothing to decide and nothing dangerous near, judged only by what the player can see. */
function idle(): number {
  const y = w.you,
    now2 = `${w.gear} ${Math.round(y.wantH * 12)} ${Math.round(y.wantD / 4)}`;
  if (now2 !== order) {
    order = now2;
    busyT = Math.max(busyT, now + 2.5);
  }
  if (!save.quick || quickOff || rate || w.result || now < busyT || wantScope || mode === 'scope' || w.holding) return 0;
  // The first mission goes gently
  if (coach.on && coach.i === 3) {
    // The long middle of the first torpedo's run passes quicker; the last seconds do not
    const run = w.torps.find((q) => q.mine && eta.has(q.id));
    return run && eta.get(run.id)! - w.t > 14 ? 2 : 0;
  }
  if (coach.on ? coach.i !== 1 : coach.text) return 0;
  // Your own torpedo's long run passes quicker, but not its last seconds, nor anyone else's
  let rush = 8;
  for (const k of w.torps) {
    const left = (eta.get(k.id) ?? 0) - w.t;
    if (!k.mine || (left < 12 && left > -8)) return 0;
    if (left > 0) rush = 4;
  }
  if (unsafe(w) || w.plan.mines || (w.sea.ice(y.x, y.z) >= 1 && y.depth < 65) || w.sea.floor(y.x, y.z) - y.depth < 14) return 0;
  for (const c of w.contacts.values()) {
    const d = Math.hypot(c.belief.mx - y.x, c.belief.mz - y.z);
    if ((c.kind === 'escort' || c.kind === 'hunter') && w.t - c.last < 90) {
      if (d < 350) return 0;
      rush = Math.min(rush, d < 800 ? 2 : d < 1600 ? 4 : 8);
    }
    if (c.kind === 'raft' && d < 500) return 0;
    if (c.kind !== 'raft' && w.ready() && w.aim(c).odds >= (coach.on ? 0.75 : 0.6)) return 0;
  }
  return coach.on ? 2 : rush;
}
function advance(real: number, draw = true) {
  now += real;
  const live = screen === 'game' && !paused,
    game = live || !!attractW;
  let dt = 0;
  if (game) {
    if (live) {
      const turn = (keys.has('d') || keys.has('arrowright') ? 1 : 0) - (keys.has('a') || keys.has('arrowleft') ? 1 : 0);
      w.rudder = turn;
      if (turn) halt();
      if (wantScope && w.canScope) setView('scope');
      // The crew talks when there is nothing more pressing to say
      if (later.length && now > later[0].at && !coach.text && !lines.some((q) => q.tone === 'red' || q.tone === 'amber')) {
        const q = later.shift()!;
        voice = q.who;
        note(q.text, q.who === 'ravn' ? 'amber' : 'bone', 9);
        voice = '';
      }
    }
    if (live) {
      const was = quick;
      quick = idle();
      if (quick && !hinted && !coach.text && (!save.skipped || (!was && !lines.length))) {
        hinted = true;
        if (save.skipped) note('Quiet water. Time runs faster until something needs you.', 'bone');
        else
          coach.once(
            'skip',
            'Nothing to do just now? Skip ahead: minutes pass in a moment, and it stops when something needs you.',
            now,
            'skip',
          );
      }
    }
    dt = real * (live ? pace() : 1);
    acc += dt;
    let n = 0;
    while (acc >= DT && n++ < 40) {
      remember();
      w.step();
      acc -= DT;
      if (live) {
        const had = w.events.length > seen;
        while (seen < w.events.length) hear(w.events[seen++]);
        const why = skip?.check(w);
        // The crew has just said it, unless it is something only the skip was watching
        if (why) halt(had && lines.some((q) => q.at === now && q.text === why) ? '' : why);
        if (pace() === 1 && acc > 0.4) acc = 0.4;
      }
    }
    if (acc > DT) acc = 0;
  }
  if (live) {
    coach.on ||= false;
    if (save.hints || mission.teach) coach.update(w, now);
    if (mode === 'scope' && !w.scope) setView('room');
    // Holding the periscope on a ship measures it
    if (mode === 'scope') {
      const id = stage.surface.aimed(w);
      markT = id && id === aimed ? markT + real : 0;
      aimed = id;
      const p = clamp(markT / 1.4, 0, 1),
        b = w.find(id);
      $('.ring').setAttribute('stroke-dasharray', `${p * 100} 100`);
      if (p >= 1) {
        w.mark(id);
        markT = 0.9;
        hold = now + 3;
      }
      $('.look').textContent = b
        ? now < hold
          ? `${b.name === NAMES[b.kind] ? NAMES[b.kind] : b.name}, ${far(Math.hypot(b.x - w.you.x, b.z - w.you.z))}. Marked on the chart.`
          : 'Hold steady to measure it.'
        : `${degrees(stage.surface.yaw)}° ${wind(stage.surface.yaw)}. Drag to look around, tap to zoom.`;
    }
    // Dread lasts while there is a reason for it
    const by = (x: number, z: number) => Math.hypot(x - w.you.x, z - w.you.z);
    if (w.charges.some((c) => by(c.x, c.z) < 700) || w.torps.some((k) => !k.mine && by(k.x, k.z) < 2200)) scare(0.9);
    else if ([...w.contacts.values()].some((c) => c.kind === 'escort' && w.t - c.last < 6 && by(c.belief.mx, c.belief.mz) < 420))
      scare(0.55);
    dread = w.result ? 0 : Math.max(0, dread - real / 22);
    stage.room.dread += (dread - stage.room.dread) * Math.min(1, real * 1.5);
    // After a torpedo is gone, stay a moment and then go back
    if (stage.deep.follow && !w.torps.some((k) => k.id === stage.deep.follow)) {
      followT += real;
      if (followT > 9) setView(before === 'scope' ? 'room' : before);
    }
    if ((slowT += real) > 0.12) {
      slowT = 0;
      $('.dread').style.opacity = String(clamp(stage.room.dread * 0.9, 0, 0.9));
      refresh();
    }
    if (w.result) {
      if (!endT) keep();
      endT += real;
      if (endT > (w.you.sunk ? 5.5 : stage.deep.follow ? 8.5 : 4)) {
        endT = 0;
        finish();
        return;
      }
    } else endT = 0;
  }
  if (!draw) return;
  if (screen === 'after' && after) {
    const end = w.frames[w.frames.length - 1].t;
    if (playing) {
      if (rest > 0) rest -= real;
      else mapT = Math.min(end, mapT + real * Math.max(6, end / 40));
    }
    let at = -1;
    for (const [i, m] of tale.entries()) if (m.t <= mapT + 0.3) at = i;
    if (playing && mapT >= end && rest <= 0 && told >= at) playing = false;
    // One moment at a time, each with its pause
    if (playing && told > -2) at = rest > 0 ? told : Math.min(at, told + 1);
    if (at !== told) {
      if (at >= 0 && at === told + 1 && playing)
        rest = clamp(1 + (tale[at].text.length + (tale[at].why?.length ?? 0)) / 45, 1.4, 4);
      told = at;
      const m = tale[at];
      $('.tale').className = `tale ${m?.tone ?? ''}`;
      $('.tale').innerHTML = m
        ? `<b>${esc(m.text)}</b>${m.why ? ` ${esc(m.why)}` : ''}`
        : 'The red shapes show where they thought you were. You could not see them at the time.';
    }
    after.replay(w, mapT, { teal: true, red: true });
    const s = $<HTMLInputElement>('.scrub input');
    s.value = String(mapT);
    $('.scrub output').textContent = clock(mapT);
    const b = $('[data-do=play]');
    if (b.dataset.on !== String(playing)) {
      b.dataset.on = String(playing);
      b.innerHTML = playing ? ICONS.pause : ICONS.play;
      b.setAttribute('aria-label', playing ? 'Pause' : 'Play');
    }
    let cur: Element | null = null;
    for (const m of page.querySelectorAll<HTMLElement>('[data-t]')) if (+m.dataset.k! === at) cur = m;
    for (const m of page.querySelectorAll('.now')) if (m !== cur) m.classList.remove('now');
    cur?.classList.add('now');
    return;
  }
  const step = paused ? 0 : dt;
  if (attractW) stage.deep.yaw += real * 0.05;
  between(clamp(acc / DT, 0, 1), () => {
    stage.draw(mode, w, step, real, save.calm);
    if (screen === 'game') {
      chart.top = $('.read').offsetHeight;
      chart.draw(w, now, real);
      gauge.draw(w, real);
      strip.draw(w, chart.picked);
    }
  });
}
let drawn = 0;
function loop(t: number) {
  requestAnimationFrame(loop);
  if (document.hidden) return;
  if (lastFrame && t - lastFrame < 13.2) return; // about 60 to 72 pictures a second is plenty
  const ms = lastFrame ? t - lastFrame : 16;
  lastFrame = t;
  const real = Math.min(0.1, ms / 1000);
  if (ms < 200 && screen !== 'after') stage.pace(ms);
  drawn++;
  advance(real);
  audio.update(screen === 'game' ? w : null, mode, real, dread);
}

// --- For the browser tests: move time forward without waiting
declare global {
  interface Window {
    hunt: unknown;
  }
}
window.hunt = {
  get world() {
    return w;
  },
  get screen() {
    return screen;
  },
  get view() {
    return mode;
  },
  chart,
  stage: () => stage,
  begin: (id: string, level: LevelId = 'easy', seed = 1) => {
    save.level = level;
    begin(missionById(id), seed);
  },
  /** Puts the boat at one stop of a patrol. */
  stop: (o: object, i: number, seed = 1) => {
    save.tour = { ...newTour(1, 'easy'), ...o };
    place = places(save.tour)[i];
    begin(leg(save.tour, place), seed);
  },
  places: (o: object) => places({ ...newTour(1, 'easy'), ...o }),
  get tour() {
    return save.tour;
  },
  get dread() {
    return dread;
  },
  note,
  coach: () => coach,
  skip: (s: number) => {
    for (let i = 0; i < s * 10 && screen === 'game'; i++) advance(0.1 / pace(), false);
    refresh();
  },
  setView,
  get real() {
    return now;
  },
  pause,
  /** Lets a scripted captain play for a while, for testing the pictures and pages. */
  auto: async (style: 'careful' | 'sloppy' | 'reckless', secs: number, seed = 1) => {
    const { Captain } = await import('./sim/captains.ts'),
      c = new Captain(w, style, seed),
      me = w;
    for (let i = 0; i < secs * 10 && w === me && screen === 'game' && !w.result; i++) {
      c.tick();
      advance(0.1, false);
    }
    return w.t;
  },
  fps: async (secs: number) => {
    let n = 0;
    const t = performance.now(),
      d = drawn;
    while (performance.now() - t < secs * 1000) (await new Promise((r) => requestAnimationFrame(r)), n++);
    return {
      shown: +((drawn - d) / secs).toFixed(1),
      triangles: stage.r.info.render.triangles,
      calls: stage.r.info.render.calls,
      sharp: stage.r.getPixelRatio(),
    };
  },
};

// --- Go
await Promise.all(
  ['500 16px "Sofia Sans Condensed"', '700 16px "Sofia Sans Condensed"', '600 16px Spectral'].map((f) => document.fonts.load(f)),
).catch(() => 0);
try {
  stage = new Stage(view);
  audio.level(save.volume, save.muted);
  title();
  requestAnimationFrame((t) => {
    loop(t);
    $('#load').classList.add('gone');
    setTimeout(() => $('#load').remove(), 900);
  });
} catch (e) {
  console.error(e);
  $('#load p').textContent = 'This game needs WebGL, which this browser has turned off.';
}
