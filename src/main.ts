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
import { LEVELS, type Event, type LevelId, type Mission } from './sim/types.ts';
import { DT, NAMES, SCOPE, World, far } from './sim/world.ts';
import { moments, verdict } from './ui/after.ts';
import { Audio } from './ui/audio.ts';
import { AMBER, BONE, Chart, RED, TEAL } from './ui/chart.ts';
import { Coach } from './ui/coach.ts';
import { Gauge, Strip } from './ui/gauge.ts';
import { ICONS } from './ui/icons.ts';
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
type Screen = 'title' | 'missions' | 'brief' | 'game' | 'after';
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
  hold = 0;
const keys = new Set<string>();

// --- The page
ui.innerHTML = `
<div class="hud" hidden>
  <div class="over">
    <div class="goals"></div>
    <div class="top">
      <button class="pill time" data-do="time" aria-label="Time speed"><b>×1</b><span class="clock">0:00</span></button>
      <button class="round" data-do="pause" aria-label="Pause">${ICONS.pause}</button>
    </div>
    <div class="coach" hidden role="status"></div>
    <div class="lens" hidden><svg viewBox="-100 -100 200 200"><defs><radialGradient id="lg"><stop offset=".86" stop-color="#000" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity=".85"/></radialGradient></defs>
      <path fill-rule="evenodd" fill="#050303" d="M-900-900H900V900H-900zM0-92A92 92 0 1 0 0 92 92 92 0 1 0 0-92z"/><circle r="92" fill="url(#lg)"/>
      <g stroke="#e9e1cc" stroke-opacity=".62" stroke-width=".5"><path d="M-84 0H-9M9 0H84M0-84V-9M0 9V84"/><path class="ticks" d=""/></g><circle class="ring" r="21" fill="none" stroke="#5fd8c8" stroke-width="1" stroke-dasharray="0 100" pathLength="100" transform="rotate(-90)"/></svg><p class="look"></p></div>
    <div class="log" aria-live="polite"></div>
    <div class="tabs">
      <button data-view="room">${ICONS.room}<span>Room</span></button><button data-view="outside">${ICONS.outside}<span>Outside</span></button><button data-view="scope">${ICONS.scope}<span>Periscope</span></button>
    </div>
  </div>
  <div class="desk">
    <div class="strip"><canvas></canvas><span>Sounds by direction</span></div>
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
  const n = MISSIONS.filter((m) => save.won[m.id]?.[save.level]).length;
  show(
    'title',
    `<div class="hero"><h1>Submarine<br>Hunt</h1><p>One boat in dark water. You cannot see them. Listen, work out where they are, and shoot before they hear you.</p>
    <div class="col"><button class="main" data-do="missions">${n ? 'Continue' : 'Start'}</button><button data-do="patrol">Quick patrol</button><button data-do="options">Settings</button><button data-do="help">How it works</button></div></div>`,
  );
}
function missions() {
  const next = MISSIONS.find((m) => !save.won[m.id]?.[save.level])?.id;
  show(
    'missions',
    `<header><button data-do="title">Back</button><h2>Missions</h2><div class="lv">${levelPick()}</div></header>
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
    <ul>${m.goals.map((g) => `<li>${g.text}</li>`).join('')}</ul><p class="tip">${m.tip}</p>${levelPick(m)}
    <div class="row"><button class="main" data-do="go">Begin</button>${m.id.startsWith('patrol') ? '<button data-do="patrol">Another patrol</button>' : ''}<button data-do="${m.id.startsWith('patrol') ? 'title' : 'missions'}">Back</button></div></div></article>`,
  );
  thumb($('article canvas', page), m);
}
function help() {
  modal(`<h2>How it works</h2>
  <dl><dt style="color:${TEAL}">Teal is what you know</dt><dd>Each sound gives a direction, not a distance. A cloud shows every place it could be. Move across the sound and the cloud shrinks.</dd>
  <dt style="color:${AMBER}">The amber ring is your noise</dt><dd>A warship inside it could hear you. Slow down and it shrinks. Go below the cold line and it shrinks a lot.</dd>
  <dt style="color:${RED}">Red is what they know</dt><dd>You only see it afterwards, on the replay map. They never get to cheat: they know what they heard, saw or found with a ping, and nothing else.</dd></dl>
  <p>A <b>ping</b> is a loud pulse that echoes off everything. You see them all, and they all hear it. Every third ping they hear brings another warship.</p>
  <p><b>Torpedoes</b> run to where the target should be, then listen for it. The number on the button is your chance to hit.</p>
  <p><b>Hiding:</b> the cold line, the seabed, wrecks and ice all help. A warship cannot find what is straight below it.</p>
  <h3>Keys</h3><p class="keys"><span><kbd>A</kbd><kbd>D</kbd> turn</span> <span><kbd>W</kbd><kbd>S</kbd> speed</span> <span><kbd>R</kbd><kbd>F</kbd> up and down</span> <span><kbd>Space</kbd> ping</span> <span><kbd>Enter</kbd> fire</span> <span><kbd>Q</kbd> decoy</span> <span><kbd>Tab</kbd> next target</span> <span><kbd>1</kbd><kbd>2</kbd><kbd>3</kbd> views</span> <span><kbd>T</kbd> time</span> <span><kbd>P</kbd> pause</span> <span><kbd>M</kbd> mute</span></p>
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
function pause(on = !paused) {
  if (screen !== 'game' || w.result) return;
  paused = on;
  $('.modal')?.remove();
  audio.quiet(on);
  if (on)
    modal(
      `<h2>Paused</h2><p>${mission.name}, ${LEVELS[w.level.id].name}</p><div class="col"><button data-do="restart">Start again</button><button data-do="options2">Settings</button><button data-do="help2">How it works</button><button data-do="leave">Leave mission</button></div>`,
      'Resume',
    );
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
}
function begin(m: Mission, seed = 1 + Math.floor(Math.random() * 9999)) {
  mission = m;
  attractW = null;
  w = new World(m, save.level, seed);
  coach = new Coach(!!m.teach, touch);
  if (m.teach) w.setGear(0);
  seen = rate = 0;
  quick = 0;
  quickOff = false;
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
  $('.log').innerHTML = '';
  show('game');
  chart.setWorld(w);
  strip.clear();
  setView('room');
  if (!m.teach) note(m.tip, 'bone', 9);
  if (m.id === 'cold-water')
    coach.once(
      'dive',
      'To dive, tap the depth column beside the chart, below the dashed line marked Cold. Then tap the chart to steer and choose a speed.',
      now + 6,
      'depth',
    );
  refresh();
}
function finish() {
  const won = !!w.result?.won,
    s = w.seals(),
    bits = s.reduce((a, b, i) => a | (b ? 1 << i : 0), 0);
  let fresh = false;
  if (won) {
    const o = (save.won[mission.id] ??= {});
    fresh = ((o[save.level] ?? 0) | bits) !== o[save.level];
    o[save.level] = (o[save.level] ?? 0) | bits;
    store(save);
  }
  void fresh;
  const list = moments(w),
    i = MISSIONS.findIndex((m) => m.id === mission.id),
    next = won && i >= 0 && i < MISSIONS.length - 1,
    end = w.frames[w.frames.length - 1].t;
  show(
    'after',
    `<section class="story"><h2>${won ? 'Mission complete' : w.you.sunk ? 'Boat lost' : 'Mission failed'}</h2><p class="verdict">${esc(verdict(w))}</p>
    <div class="result">${seals(bits, true)}<span>${w.fired ? `${w.hits} of ${w.fired} torpedoes hit` : 'No torpedoes fired'}<br>${clock(w.t)} at sea, hull ${Math.round(w.you.hull)}%</span></div>
    <h3>How it happened</h3><ol>${list.map((m, k) => `<li><button data-t="${m.t}" class="${m.tone}" data-k="${k}"><time>${clock(m.t)}</time><span>${esc(m.text)}${m.why ? `<i>${esc(m.why)}</i>` : ''}</span></button></li>`).join('')}</ol>
    <div class="row">${next ? `<button class="main" data-mission="${MISSIONS[i + 1].id}">Next: ${MISSIONS[i + 1].name}</button><button data-do="retry">Again</button>` : `<button class="main" data-do="retry">Try again</button>`}<button data-do="${i < 0 ? 'title' : 'missions'}">${i < 0 ? 'Title' : 'Missions'}</button></div></section>
    <section class="replay"><div class="stagemap"><canvas></canvas><p class="key"><span style="color:${TEAL}">What you knew</span><span style="color:${RED}">What they knew</span><span style="color:${AMBER}">Your noise</span></p></div>
    <div class="scrub"><button class="round" data-do="play" aria-label="Play">${ICONS.play}</button><input type="range" min="0" max="${end}" step="0.5" value="0" aria-label="Time"><output>0:00</output></div></section>`,
  );
  after = new Chart($<HTMLCanvasElement>('.stagemap canvas'));
  after.setWorld(w);
  mapT = 0;
  playing = true;
  resize();
}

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
          `The periscope needs the boat near the surface, where it is easier to hear and see. Tap again to come up from ${Math.round(w.you.depth)} to ${SCOPE} metres.`,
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
  put('[data-view=scope] span', now - askT < 6 ? 'Come up?' : 'Periscope');
}
function gear(g: number) {
  if (g === w.gear) return;
  w.setGear(g);
  audio.play('lever');
}
function fire() {
  const c = w.contacts.get(chart.picked);
  if (!c)
    return note(w.contacts.size ? 'Choose a target on the chart first.' : 'Nothing to shoot at yet. Keep listening.', 'amber');
  const n = w.torps.length;
  if (!w.fire(c.id)) return note(w.left ? 'The tubes are still loading.' : 'No torpedoes left.', 'amber');
  const k = w.torps[n];
  if (k && mode !== 'scope') {
    before = mode;
    mode = 'outside';
    stage.deep.follow = k.id;
    followT = 0;
    tabs();
    resizeSoon();
  }
}
const act: Record<string, () => void> = {
  title,
  missions,
  options,
  help,
  patrol: () =>
    brief(patrol(save.patrols + 1 + (mission.id === `patrol-${save.patrols + 1}` ? 1 + Math.floor(Math.random() * 900) : 0))),
  go: () => begin(mission),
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
    else {
      attract();
      missions();
    }
  },
  options2: options,
  help2: help,
  pause: () => pause(),
  time: () => {
    if (quick) {
      quick = 0;
      quickOff = true;
      note('Time stays at normal speed for the rest of this mission, unless you tap here again.', 'bone');
    } else rate = (rate + 1) % RATES.length;
    refresh();
  },
  ping: () => {
    if (!w.ping()) note('The sonar needs a few seconds before it can ping again.', 'amber');
  },
  fire,
  decoy: () => {
    if (!w.dropDecoy()) note('No decoys left.', 'amber');
  },
  centre: () => (chart.auto = true),
  play: () => {
    playing = !playing;
    if (playing && mapT >= w.frames[w.frames.length - 1].t) mapT = 0;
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
    else brief(mission);
  } else if (d.mission) {
    if (screen === 'after') attract();
    brief(missionById(d.mission));
  } else if (d.t) {
    mapT = Math.max(0, +d.t - 6);
    playing = true;
  } else if (d.do) act[d.do]?.();
  if (screen === 'game') {
    b.blur();
    refresh();
  }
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
addEventListener('blur', () => keys.clear());
document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    if (screen === 'game' && !paused && !w.result) pause(true);
    else audio.quiet(true);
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
    if (c && c !== chart.picked) chart.picked = c;
    else {
      const p = chart.world2(x, y);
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
    L = w.plan.sea.layer,
    s = d < 22 ? SCOPE : L && Math.abs(d - L) < 7 ? L + 12 : Math.round(d / 5) * 5;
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

// --- What the crew says
function note(text: string, tone = 'bone', secs = 7) {
  const l = $('.log'),
    d = document.createElement('p');
  if (l.lastElementChild?.textContent === text) return;
  d.className = tone;
  d.textContent = text;
  l.append(d);
  while (l.children.length > (innerHeight < 480 || innerWidth < 700 ? 2 : 4)) l.firstElementChild!.remove();
  setTimeout(() => d.classList.add('old'), secs * 1000);
  setTimeout(() => d.remove(), secs * 1000 + 700);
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
    say = true;
  switch (e.kind) {
    case 'heard':
    case 'fixed':
      say = easy;
      tone = 'red';
      break;
    case 'contact':
      tone = 'teal';
      arc(TEAL, 'New sound', 0.3);
      audio.play('contact', 0.5, rel);
      if (!chart.picked && e.id && w.contacts.get(e.id)?.kind !== 'raft') chart.picked = e.id;
      break;
    case 'classed':
      tone = 'teal';
      break;
    case 'lost':
    case 'foelost':
      tone = 'teal';
      break;
    case 'ping':
      tone = 'amber';
      audio.play('ping');
      coach.once(
        'ping',
        'They heard that too. Turn now: if they find you twice on the same course, they can work out where you will be next.',
        now,
      );
      break;
    case 'foeping':
      tone = 'red';
      arc(RED, 'Ping');
      audio.play('foeping', s, rel);
      coach.once(
        'foeping',
        'That was their ping. If the echo comes back from you, they know where you are. Point your nose or tail at them to give a weaker echo, or get below the cold line.',
        now,
      );
      break;
    case 'launch':
      audio.play('launch');
      stage.room.jolt(0.25);
      break;
    case 'foelaunch':
      tone = 'red';
      arc(RED, 'Torpedo');
      audio.play('torpedo', 1, rel);
      coach.once('foelaunch', 'A torpedo is coming. Drop a decoy, turn sideways to it, and change depth.', now);
      break;
    case 'help':
      tone = 'red';
      coach.once(
        'help',
        'Every third ping they hear brings another warship. One good ping is worth it. Ping all the time and they close in.',
        now,
      );
      break;
    case 'splash':
      tone = 'red';
      arc(RED, 'Splash', 0.3);
      audio.play('splash', s, rel);
      coach.once('splash', 'Depth charges take time to sink. Turn, change depth and speed up while the noise covers you.', now);
      break;
    case 'blast':
      arc('#ffb36a', undefined, s);
      say = s > 0.2;
      audio.play('blast', s, rel);
      stage.room.jolt(clamp(s * 1.1, 0, 1));
      if (mode === 'outside') stage.deep.blast(e.x!, e.z!, e.depth ?? 8, 1);
      if (mode === 'scope') stage.surface.blast(e.x!, e.z!, 1, e.depth ?? 8);
      if (s > 0.4 && !save.noflash) flash();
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
  if (say) note(e.text, tone, tone === 'red' ? 8 : 6);
}
function flash() {
  const o = $('.over');
  o.classList.remove('flash');
  void o.offsetWidth;
  o.classList.add('flash');
}

// --- The controls show the truth
let last = '';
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
  put('[data-view=scope] span', now - askT < 6 ? 'Come up?' : 'Periscope');
  const slip = w.plan.goals.map((g, i) => {
    const on = !w.done[i] && w.done.slice(0, i).every(Boolean),
      n =
        g.kind === 'sink' && g.need > 1
          ? ` <em>${w.boats.filter((b) => b.target && b.sunk).length} of ${g.need}</em>`
          : g.kind === 'rescue'
            ? ` <em>${w.saved} of ${g.need}</em>`
            : g.kind === 'reach'
              ? ` <em>${far(Math.max(0, Math.hypot(g.x - y.x, g.z - y.z) - g.r))}</em>`
              : g.kind === 'slip' && on
                ? ` <em>${w.slipped > 0 ? 'Nobody is on to you' : 'They are still hunting'}</em>`
                : '';
    return `<p class="${w.done[i] ? 'done' : on ? 'on' : ''}">${w.done[i] ? ICONS.done : ''}${g.text}${n}</p>`;
  });
  if (w.holding) slip.push(`<p class="on hold">Hold still <em>${Math.ceil(20 - w.holding)}</em></p>`);
  put('.goals', slip.join(''));
  const noisy = w.heardAt();
  put(
    '.read',
    `<span><b>${Math.round(y.depth)}</b> m deep</span><span><b>${degrees(y.h)}°</b> ${wind(y.h)}</span><span class="amb">Noise reaches <b>${far(noisy)}</b></span><span class="${y.hull < 40 ? 'bad' : ''}">Hull <b>${Math.max(0, Math.round(y.hull))}%</b></span>`,
  );
  const wait = Math.ceil(8 - (w.t - w.pingAt));
  $('.ping').classList.toggle('off', wait > 0);
  put('.ping i', wait > 0 ? `Ready in ${wait} s` : '<u>Shows all, </u>gives you away');
  $('.decoy').classList.toggle('off', !w.decoysLeft);
  put('.decoy i', w.decoysLeft ? `${w.decoysLeft} left` : 'None left');
  const f = $('.fire'),
    ready = w.ready(),
    a = c && w.aim(c),
    odds = a ? Math.round(a.odds * 100) : 0;
  let s = '';
  if (!w.left) s = w.fired ? 'No torpedoes left' : 'None carried';
  else if (!ready) s = `Loading, ${Math.ceil(Math.min(...w.tubes) - w.t)} s`;
  else if (!c) s = `${w.left} left. No target yet`;
  else if (a) s = `${c.label}, ${far(a.far)}. ${w.left} left`;
  f.classList.toggle('off', !ready || !c);
  f.classList.toggle('good', ready > 0 && odds >= 60);
  put('.fire i', s);
  put('.fire em', c && w.left ? `${odds}%<small>chance</small>` : '');
  $('[data-do=centre]').hidden = chart.auto;
  // The guide
  const t = coach.text,
    k = $('.coach');
  if (t !== last) {
    last = t;
    k.hidden = !t;
    k.textContent = t;
    for (const e of hud.querySelectorAll('.lit')) e.classList.remove('lit');
    const m = { gear: '.gear', chart: '.sheetmap', time: '.time', fire: '.fire', depth: '.depth' }[coach.show];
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
const pace = () => (w.result ? 1 : rate ? RATES[rate] : quick || 1);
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
  if (coach.on ? coach.i !== 3 : coach.text) return 0;
  if (w.torps.length || w.plan.mines || (w.sea.ice(y.x, y.z) >= 1 && y.depth < 65) || w.sea.floor(y.x, y.z) - y.depth < 14)
    return 0;
  let rush = 8;
  for (const c of w.contacts.values()) {
    const d = Math.hypot(c.belief.mx - y.x, c.belief.mz - y.z);
    if ((c.kind === 'escort' || c.kind === 'hunter') && w.t - c.last < 90) {
      if (d < 350) return 0;
      rush = Math.min(rush, d < 800 ? 2 : d < 1600 ? 4 : 8);
    }
    if (c.kind === 'raft' && d < 500) return 0;
    if (c.kind !== 'raft' && w.ready() && w.aim(c).odds >= 0.6) return 0;
  }
  return coach.on ? 4 : rush;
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
      if (wantScope && w.canScope) setView('scope');
    }
    if (live) {
      const was = quick;
      quick = idle();
      if (quick && !was && !hinted) {
        hinted = true;
        note('Quiet water. Time runs faster until something needs you.', 'bone');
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
        while (seen < w.events.length) hear(w.events[seen++]);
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
    // After a torpedo is gone, stay a moment and then go back
    if (stage.deep.follow && !w.torps.some((k) => k.id === stage.deep.follow)) {
      followT += real;
      if (followT > 9) setView(before === 'scope' ? 'room' : before);
    }
    if ((slowT += real) > 0.12) {
      slowT = 0;
      refresh();
    }
    if (w.result) {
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
      mapT = Math.min(end, mapT + real * Math.max(6, end / 45));
      if (mapT >= end) playing = false;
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
    for (const m of page.querySelectorAll<HTMLElement>('[data-t]')) if (+m.dataset.t! <= mapT + 0.6) cur = m;
    for (const m of page.querySelectorAll('.now')) if (m !== cur) m.classList.remove('now');
    cur?.classList.add('now');
    return;
  }
  const step = paused ? 0 : dt;
  if (attractW) stage.deep.yaw += real * 0.05;
  between(clamp(acc / DT, 0, 1), () => {
    stage.draw(mode, w, step, real, save.calm);
    if (screen === 'game') {
      chart.draw(w, now, real);
      gauge.draw(w, real);
      strip.draw(w);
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
  audio.update(screen === 'game' ? w : null, mode, real);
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
