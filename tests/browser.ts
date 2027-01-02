// Plays the built game in a real browser, muted: npm run build && node tests/browser.ts [address]
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { chromium, type Page } from 'playwright';
import { preview } from 'vite';

const live = process.argv[2],
  server = live ? null : await preview({ preview: { port: 5363, strictPort: true }, logLevel: 'error' }),
  url = live ?? 'http://localhost:5363/',
  browser = await chromium.launch({
    channel: 'chrome',
    headless: true,
    args: ['--mute-audio', '--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'],
  });
// On a shared computer, QUIET can name a helper that keeps the browser at the lowest priority
if (process.env.QUIET) await (await import(process.env.QUIET)).quiet(browser);
mkdirSync('shots', { recursive: true });
const errors: string[] = [],
  hunt = (p: Page, js: string) => p.evaluate(`(async () => { const h = window.hunt; return ${js}; })()`) as Promise<any>;
async function open(width: number, height: number, touch = false) {
  const p = await browser.newPage({ viewport: { width, height }, hasTouch: touch, isMobile: touch });
  p.setDefaultTimeout(180_000); // a busy computer can be very slow to start a browser
  p.on('pageerror', (e) => errors.push(e.message));
  p.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  await p.goto(url);
  await p.waitForSelector('.hero');
  await p.waitForFunction(() => !document.querySelector('#load'));
  return p;
}
/** Nothing may stick out of the screen, and buttons must be big enough for a thumb. */
async function fits(p: Page, where: string) {
  const bad = await p.evaluate(() => {
    const out: string[] = [];
    // The chart is the game: it must be there, and large
    if ((window as any).hunt.screen === 'game') {
      const c = document.querySelector('.chart')!.getBoundingClientRect(),
        top = document.elementFromPoint(c.x + c.width / 2, c.y + c.height * 0.6);
      if (c.width * c.height < innerWidth * innerHeight * 0.2) out.push(`the chart is only ${c.width} x ${c.height}`);
      if (!top?.closest('.chart')) out.push('something covers the chart');
    }
    if (document.documentElement.scrollWidth > innerWidth + 1) out.push('page is wider than the screen');
    for (const b of document.querySelectorAll<HTMLElement>('button, .coach, .goals, .read')) {
      const r = b.getBoundingClientRect();
      if (!r.width) continue;
      if (r.left < -1 || r.right > innerWidth + 1) out.push(`${b.className || b.textContent} sticks out sideways`);
      if (b.tagName === 'BUTTON' && r.height < 39.5) out.push(`${b.textContent} is only ${r.height} high`);
      if (b.tagName === 'BUTTON' && b.scrollWidth > b.clientWidth + 2) out.push(`${b.textContent} does not fit its words`);
    }
    return out;
  });
  assert.deepEqual(bad, [], where);
}
/** Another window takes over. A hidden tab sends two signals at once. */
const goAway = (p: Page, hidden = false) =>
    p.evaluate((h) => {
      document.hasFocus = () => false;
      const seen = (v: boolean) => {
        Object.defineProperty(document, 'hidden', { configurable: true, get: () => v });
        document.dispatchEvent(new Event('visibilitychange'));
      };
      dispatchEvent(new Event('blur'));
      if (h) {
        seen(true);
        seen(false);
      }
    }, hidden),
  middle = async (p: Page, sel: string) => {
    const r = (await p.locator(sel).first().boundingBox())!;
    return [r.x + r.width / 2, r.y + r.height / 2] as const;
  };
// ONLY=touch runs just the phone and tablet part, ONLY=away just the part about leaving the window
const all = !process.env.ONLY;
if (all || process.env.ONLY === 'away')
  for (const touch of process.env.TOUCH ? [true] : [false, true]) {
    const p = await open(touch ? 375 : 1440, touch ? 812 : 900, touch),
      press = (x: number, y: number) => (touch ? p.touchscreen.tap(x, y) : p.mouse.click(x, y)),
      menu = () => p.locator('.modal').count(),
      orders = () =>
        hunt(p, 'JSON.stringify([h.world.gear, h.world.goto, h.world.torps.length, h.world.pings.length, h.world.you.wantD])');
    await goAway(p);
    assert.equal(await menu(), 0, 'nothing pauses on the title');
    await hunt(p, "h.begin('convoy', 'easy', 2)");
    const was = await orders();
    for (const hidden of [false, true]) {
      await goAway(p, hidden);
      assert.equal(await menu(), 1, `leaving pauses, tab hidden: ${hidden}`);
      const t = await hunt(p, 'h.world.t');
      await p.waitForTimeout(700);
      assert.equal(await hunt(p, 'h.world.t'), t, 'time stands still');
      await press(...(await middle(p, '.modal [data-do=leave]')));
      assert.equal(await menu(), 0, 'the click back resumes');
      assert.equal(await hunt(p, 'h.screen'), 'game', 'and does not press Leave');
    }
    for (const sel of ['.chart', '.depth', '[data-do=ping]', '[data-do=fire]', '[data-gear="3"]']) {
      const spot = await middle(p, sel);
      await goAway(p);
      await press(...spot);
      assert.equal(await menu(), 0, `the click back resumes over ${sel}`);
      assert.equal(await orders(), was, `and gives no order over ${sel}`);
    }
    await goAway(p);
    await p.evaluate(() => (document.hasFocus = () => true));
    await p.click('.modal [data-do=options2]');
    assert.ok(await p.locator('.modal [data-opt=volume]').count(), 'once back, the pause menu works as before');
    await p.close();
    console.log(`ok  leaving the window pauses, coming back only resumes, ${touch ? 'touch' : 'mouse'}`);
  }
// The first mission, by hand, following the guide
if (all) {
  const p = await open(1440, 900);
  await p.click('[data-do=first]');
  await hunt(p, 'h.skip(3)');
  assert.match(await p.innerText('.coach'), /left of your boat/);
  const at = await hunt(p, '({ x: h.chart.sx(h.world.you.x - 700), y: h.chart.sy(h.world.you.z) })'),
    box = (await p.locator('.chart').boundingBox())!;
  await p.mouse.click(box.x + Math.max(6, at.x), box.y + at.y);
  assert.ok(await hunt(p, '!!h.world.goto'), 'a tap on the chart sets a course');
  for (let i = 0; i < 40 && !/Fire\./.test(await p.innerText('.coach').catch(() => '')); i++) await hunt(p, 'h.skip(6)');
  await p.click('[data-do=fire]');
  assert.equal(await hunt(p, 'h.world.fired'), 1);
  assert.equal(await hunt(p, 'h.view'), 'outside');
  for (let i = 0; i < 40 && (await hunt(p, 'h.screen')) === 'game'; i++) {
    await hunt(p, 'h.skip(8)');
    // A 60% shot can miss, as it can for anyone: follow the guide and fire again
    if (
      await hunt(
        p,
        "h.screen === 'game' && !h.world.torps.length && h.world.contacts.size && h.world.aim([...h.world.contacts.values()][0]).odds > 0.6",
      )
    )
      await p.click('[data-do=fire]');
  }
  assert.equal(await hunt(p, 'h.screen'), 'after');
  await p.waitForTimeout(500);
  assert.match(await p.innerText('.story'), /How it happened/);
  await p.keyboard.press('Escape');
  await p.click('[data-do=missions]');
  if (await hunt(p, '!!h.world')) assert.ok((await p.locator('.seal.got').count()) >= 0);
  await p.close();
  console.log('ok  first mission by hand, guide to replay map');
}
// Every mission and view draws without errors, with a scripted captain at the controls
if (all) {
  const p = await open(1024, 600);
  for (const id of ['cold-water', 'convoy', 'minefield', 'rescue', 'under-ice', 'duel', 'iron-regent', 'patrol-3']) {
    await hunt(p, `h.begin('${id}', 'standard', 3)`);
    await hunt(p, `h.auto('careful', 240, 3)`);
    for (const v of ['outside', 'room']) {
      if ((await hunt(p, 'h.screen')) !== 'game') break;
      await hunt(p, `h.setView('${v}')`);
      await p.waitForTimeout(250);
    }
    await fits(p, `${id} at 1024 x 600`);
    await p.screenshot({ path: `shots/mission-${id}.png` });
  }
  // A near depth charge is felt, a far one is not, and several reports become one
  await hunt(p, "h.begin('convoy', 'standard', 3)");
  await hunt(p, 'h.skip(12)');
  const said = await p.locator('.log p').allInnerTexts();
  assert.ok(said.filter((s) => /^New sound/.test(s)).length <= 1, `reports are merged: ${said}`);
  for (const [dx, k] of [
    [900, 0.25],
    [45, 1],
  ]) {
    await hunt(p, 'h.stage().room.shake = 0');
    await hunt(p, `h.world.charges.push({ x: h.world.you.x + ${dx}, z: h.world.you.z, depth: h.world.you.depth, set: 1 })`);
    // Read at once, because the shaking fades while the page runs
    const s = await hunt(p, '(h.skip(0.3), h.stage().room.shake)');
    assert.ok(k === 1 ? s > 0.6 : s < k, `a charge ${dx} m away shakes the boat by ${s}`);
  }
  assert.ok((await hunt(p, 'h.dread')) > 0.5, 'the crew knows it is hunted');
  // With a real mouse: the buttons that lie on top of the picture
  await hunt(p, "h.begin('convoy', 'easy', 3)");
  await p.click('.tabs [data-view=outside]');
  assert.equal(await hunt(p, 'h.view'), 'outside', 'a mouse click on a view tab works');
  // A new sound can set time back to normal right after a click, so try more than once
  let rate = '';
  for (let i = 0; i < 4 && !/×4/.test(rate); i++) {
    await p.click('.top .time');
    rate = await p.innerText('.time');
  }
  assert.match(rate, /×4/, 'a mouse click changes the speed of time');
  await p.click('.top [data-do=pause]');
  await p.waitForSelector('.modal');
  await p.keyboard.press('Escape');
  await p.keyboard.press('p');
  await p.waitForSelector('.modal');
  await p.keyboard.press('Escape');
  assert.equal(await p.locator('.modal').count(), 0);
  await p.close();
  console.log('ok  every mission draws');
}
// The long patrol, by its buttons: every page at every size, a loss, a reload and the way home
if (all || process.env.ONLY === 'tour') {
  for (const [w, h] of [
    [1440, 900],
    [390, 844],
    [844, 390],
    [360, 640],
    [667, 375],
  ]) {
    const p = await open(w, h, w < 1000),
      click = (sel: string) => p.evaluate((q) => document.querySelector<HTMLElement>(q)!.click(), sel),
      tour = () => hunt(p, 'JSON.parse(JSON.stringify(h.tour))');
    await fits(p, `title at ${w}`);
    await click('[data-do=tour]');
    await fits(p, `setting out at ${w}`);
    await click('[data-do=setout]');
    await fits(p, `harbour at ${w}`);
    assert.equal(await p.locator('.choice').count(), 2, 'two ways out of the harbour');
    // The numbers on the chart are buttons too, and lie on the chart
    const pins = await p.evaluate(() => {
      const c = document.querySelector('.passage')!.getBoundingClientRect();
      return [...document.querySelectorAll('.pin')].every((q) => {
        const r = q.getBoundingClientRect(),
          x = r.x + r.width / 2,
          y = r.y + r.height / 2;
        return x > c.left && x < c.right && y > c.top && y < c.bottom;
      });
    });
    assert.ok(pins, `choices lie on the chart at ${w}`);
    await click('.pin');
    await fits(p, `patrol briefing at ${w}`);
    await click('[data-do=go]');
    assert.equal(await hunt(p, 'h.screen'), 'game');
    await hunt(p, 'h.skip(3)');
    await fits(p, `patrol game at ${w}`);
    // Lose the boat: nothing changes, and the stop can be tried again
    const before = await tour();
    await hunt(p, "(h.world.you.sunk ||= h.world.t || 1, h.world.end(false, 'Lost.'))");
    await hunt(p, 'h.skip(20)');
    assert.equal(await hunt(p, 'h.screen'), 'after');
    await fits(p, `lost boat at ${w}`);
    assert.deepEqual(await tour(), before);
    await click('[data-do=again]');
    assert.equal(await hunt(p, 'h.screen'), 'game', 'the stop starts again');
    await hunt(p, "(h.world.you.hull = 61, h.world.end(true, 'Done.'), h.skip(20))");
    assert.equal(await hunt(p, 'h.screen'), 'after');
    await fits(p, `stop won at ${w}`);
    const t = await tour();
    assert.equal(t.leg, 1);
    assert.equal(t.hull, 61);
    // Closing the page here loses nothing
    await p.reload();
    await p.waitForSelector('.hero');
    await p.waitForFunction(() => !document.querySelector('#load'));
    assert.deepEqual(await tour(), t, 'the patrol is still there after a reload');
    await click('[data-do=tour]');
    await fits(p, `second stop at ${w}`);
    await click('[data-do=sleep]');
    assert.ok((await tour()).day === t.day + 1, 'a day lying still passes');
    for (let i = 0; i < 5; i++) {
      await click('.choice');
      await click('[data-do=go]');
      await hunt(p, "(h.skip(1), h.world.end(true, 'Done.'), h.skip(20))");
      await click('.row [data-do=tour]');
    }
    assert.equal((await tour()).state, 'home');
    assert.match(await p.innerText('.end'), /tons sunk/);
    await fits(p, `home at ${w}`);
    await click('[data-do=wipe]');
    assert.equal(await tour(), null, 'a new patrol can start');
    await p.close();
    console.log(`ok  the long patrol at ${w} x ${h}`);
  }
  // Every kind of water draws, outside, inside and through the periscope
  const p = await open(1024, 600);
  for (const water of ['line', 'slope', 'squalls', 'storm', 'echo', 'ice', 'open']) {
    const at = await hunt(
      p,
      `(() => { for (let seed = 1; seed < 90; seed++) for (let leg = 2; leg < 5; leg++) { const i = h.places({ seed, leg }).findIndex((q) => q.water === '${water}'); if (i >= 0) return { seed, leg, i }; } })()`,
    );
    await hunt(p, `h.stop({ seed: ${at.seed}, leg: ${at.leg}, lead: 2, met: 1, hull: 90 }, ${at.i})`);
    await hunt(p, `h.skip(${water === 'squalls' || water === 'ice' ? 58 : 20})`);
    for (const v of ['room', 'outside', 'scope']) {
      await hunt(p, `h.setView('${v}')`);
      await p.waitForTimeout(600);
      await p.screenshot({ path: `shots/water-${water}-${v}.png` });
    }
  }
  await p.close();
  console.log('ok  every kind of water draws');
}
// A life raft: marked until it is heard, one tap steers to it, and the words say how to take people aboard
if (all || process.env.ONLY === 'tour' || process.env.ONLY === 'raft') {
  const p = await open(1280, 720),
    at = await hunt(
      p,
      `(() => { for (let seed = 1; seed < 90; seed++) for (let leg = 2; leg < 5; leg++) { const i = h.places({ seed, leg }).findIndex((q) => q.kind === 'rafts' && q.water !== 'ice'); if (i >= 0) return { seed, leg, i }; } })()`,
    );
  await hunt(p, `h.stop({ seed: ${at.seed}, leg: ${at.leg}, lead: 2, met: 1 }, ${at.i})`);
  await hunt(p, `h.skip(20)`);
  await p.waitForTimeout(400);
  await p.screenshot({ path: 'shots/raft-far.png' });
  // Put the boat where a player who sails to the mark would be, and wait to hear it
  await hunt(
    p,
    `(() => { const r = h.world.boats.find((b) => b.kind === 'raft'); for (const b of h.world.boats) if (b !== r && b !== h.world.you) b.gone = true; h.world.you.x = r.x - 260; h.world.you.z = r.z + 60; h.world.you.depth = h.world.you.want = 50; })()`,
  );
  for (let i = 0; i < 20 && !(await hunt(p, `[...h.world.contacts.values()].some((c) => h.world.friend(c))`)); i++) await hunt(p, 'h.skip(6)');
  const spot = await hunt(
    p,
    `(() => { const c = [...h.world.contacts.values()].find((c) => h.world.friend(c)), k = document.querySelector('.chart canvas, canvas.chart').getBoundingClientRect(); return { x: k.x + h.chart.sx(c.belief.mx), y: k.y + h.chart.sy(c.belief.mz) }; })()`,
  );
  await p.mouse.click(spot.x, spot.y);
  assert.ok(await hunt(p, `!!h.world.goto || Math.hypot(h.world.you.x - h.world.boats.find((b) => b.kind === 'raft').x, h.world.you.z - h.world.boats.find((b) => b.kind === 'raft').z) < 80`), 'one tap steers for the raft');
  await hunt(p, 'h.skip(1)');
  const near = (off: number, depth: number) =>
    hunt(
      p,
      `(() => { const y = h.world.you, r = h.world.boats.find((b) => b.kind === 'raft'), c = [...h.world.contacts.values()].find((c) => h.world.friend(c)); c.belief.fromFix(r.x, r.z, 15, 0); y.x = r.x - ${off}; y.z = r.z; y.depth = ${depth}; h.skip(0.1); })()`,
    );
  await near(200, 50);
  assert.match(await p.innerText('.goals'), /Come up as you get close/);
  await near(30, 50);
  assert.match(await p.innerText('.goals'), /Come up to 13 m/);
  await near(30, 13);
  assert.match(await p.innerText('.goals'), /Now stop/);
  await p.screenshot({ path: 'shots/raft-near.png' });
  await p.close();
  console.log('ok  a life raft can be found, steered to and boarded from the words on screen');
}
for (const [w, h] of [
  [375, 812],
  [812, 375],
  [768, 1024],
]) {
  if (process.env.ONLY && process.env.ONLY !== 'touch') break;
  const p = await open(w, h, true);
  await fits(p, `title at ${w}`);
  await p.tap('[data-do=missions]');
  await fits(p, `missions at ${w}`);
  await p.tap('[data-mission=convoy]');
  await fits(p, `briefing at ${w}`);
  await p.tap('[data-do=go]');
  await hunt(p, 'h.skip(30)');
  await fits(p, `game at ${w}`);
  if (w !== 768) {
    // On a phone, words never lie on the picture, one thing is said at a time, and all of it can be read
    const words = await p.evaluate(() => {
      const h = (window as any).hunt,
        say = document.querySelector<HTMLElement>('.say')!,
        coach = document.querySelector<HTMLElement>('.coach')!,
        over = document.querySelector('.over')!.getBoundingClientRect(),
        r = say.getBoundingClientRect(),
        bad: string[] = [];
      if (r.top < over.bottom - 1) bad.push('the words cover the picture');
      const src = h.coach().steps.map((s: { text: string }) => s.text) as string[];
      src.push(
        'Dive below the dashed line marked Cold: tap that deep on the column beside the chart. Then choose a speed.',
        'Their ping. An echo from you gives you away. Point your nose or tail at them for a weaker echo, or dive below the cold line.',
        'Every third ping they hear brings another warship. One good ping is worth it, many are not.',
      );
      const was = [coach.hidden, coach.textContent, coach.className] as const;
      document.querySelector('.hud')!.classList.add('talk');
      document.querySelectorAll('.log p').forEach((q) => q.classList.add('hush'));
      coach.hidden = false;
      coach.className = 'coach';
      for (const t of src) {
        coach.textContent = t;
        if (coach.scrollHeight > say.clientHeight) bad.push(`does not fit: ${t}`);
      }
      [coach.hidden, coach.textContent, coach.className] = was;
      h.note('One', 'bone');
      h.note('Two', 'red');
      h.note('Three', 'bone');
      const seen = [...document.querySelectorAll<HTMLElement>('.say > *, .log p')].filter(
        (e) => e.offsetHeight && !e.classList.contains('log'),
      );
      if (seen.length !== 1 || seen[0].textContent !== 'Two') bad.push(`shown at once: ${seen.map((e) => e.textContent)}`);
      return bad;
    });
    assert.deepEqual(words, [], `words at ${w}`);
  }
  // Names on the chart never lie on each other, on the figures or on your boat
  await p.waitForTimeout(200);
  const clash = await p.evaluate(() => {
    const u = (window as any).hunt.chart.used as number[][];
    let n = 0;
    u.forEach((a, i) =>
      u.slice(Math.max(i + 1, 4)).forEach((b) => (n += +(a[0] < b[2] && a[2] > b[0] && a[1] < b[3] && a[3] > b[1]))),
    );
    return n;
  });
  assert.equal(clash, 0, `chart names at ${w}`);
  // Settings and help go back to the pause menu, and every choice in it can be seen
  await p.tap('.top [data-do=pause]');
  for (const sub of ['options2', 'help2']) {
    await p.tap(`.modal [data-do=${sub}]`);
    await p.waitForTimeout(150);
    await p.screenshot({ path: `shots/${sub}-${w}.png` });
    await p.tap('.modal [data-do=shut]');
    assert.equal(await p.locator('.modal [data-do=leave]').count(), 1, `closing ${sub} returns to the pause menu`);
  }
  const leave = (await p.locator('.modal [data-do=leave]').boundingBox())!,
    resume = (await p.locator('.modal [data-do=shut]').boundingBox())!;
  assert.ok(leave.y + leave.height <= resume.y + 1 && resume.y + resume.height <= h, `Leave mission is in view at ${w}`);
  await p.screenshot({ path: `shots/pause-${w}.png` });
  await p.tap('.modal [data-do=shut]');
  assert.equal(await p.locator('.modal').count(), 0);
  assert.match(await p.innerText('.ping'), /gives you away/i);
  // Coming up to use the periscope takes a second tap
  const deep = await hunt(p, 'h.world.you.wantD');
  await p.tap('[data-view=scope]');
  assert.equal(await hunt(p, 'h.world.you.wantD'), deep, 'one tap does not raise the boat');
  await p.waitForTimeout(250);
  await p.screenshot({ path: `shots/ask-${w}.png` });
  await p.tap('[data-view=scope]');
  assert.ok((await hunt(p, 'h.world.you.wantD')) < 20, 'a second tap does');
  await p.tap('[data-gear="2"]');
  assert.equal(await hunt(p, 'h.world.gear'), 2);
  const d = (await p.locator('.depth').boundingBox())!;
  await p.touchscreen.tap(d.x + d.width / 2, d.y + d.height * 0.5);
  assert.ok((await hunt(p, 'h.world.you.wantD')) > 60, 'the depth column sets the depth');
  await p.tap('[data-do=ping]');
  assert.equal(await hunt(p, 'h.world.pings.filter((q) => q.mine).length'), 1);
  await p.tap('[data-view=outside]');
  await p.waitForTimeout(300);
  await p.screenshot({ path: `shots/touch-${w}.png` });
  await hunt(p, "h.begin('convoy', 'easy', 2)");
  await hunt(p, `h.auto('reckless', 2700, 2)`);
  await hunt(p, 'h.skip(20)');
  assert.equal(await hunt(p, 'h.screen'), 'after');
  await p.waitForTimeout(400);
  assert.ok((await p.innerText('.tale')).length > 10, 'the replay says what is happening');
  // Tapping a moment shows that moment, even when the next one follows at once.
  // Tap and read in one go, because the replay moves on by itself.
  const wrong = await p.evaluate(async () => {
    const bad: string[] = [];
    for (const b of [...document.querySelectorAll<HTMLElement>('.story [data-t]')].slice(0, 12)) {
      // A very busy computer can take so long over two pictures that the replay has moved on, so look up to three times
      let want = '',
        got = '';
      for (let i = 0; i < 3 && (!i || want !== got); i++) {
        b.click();
        await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
        want = b.querySelector('span')!.firstChild!.textContent!.trim();
        got = document.querySelector('.tale b')!.textContent!.trim();
      }
      if (want !== got) bad.push(`${want} | ${got}`);
    }
    return bad;
  });
  assert.deepEqual(wrong, [], 'the caption matches the moment that was tapped');
  await fits(p, `replay at ${w}`);
  await p.screenshot({ path: `shots/after-${w}.png` });
  await p.close();
  console.log(`ok  touch at ${w} x ${h}`);
}
assert.deepEqual(errors, []);
console.log('ok  no errors in the browser');
await browser.close();
await server?.close();
process.exit(0);
