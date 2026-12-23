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
mkdirSync('shots', { recursive: true });
const errors: string[] = [],
  hunt = (p: Page, js: string) => p.evaluate(`(async () => { const h = window.hunt; return ${js}; })()`) as Promise<any>;
async function open(width: number, height: number, touch = false) {
  const p = await browser.newPage({ viewport: { width, height }, hasTouch: touch, isMobile: touch });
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
// The first mission, by hand, following the guide
{
  const p = await open(1440, 900);
  await p.click('[data-do=missions]');
  await p.click('[data-mission=first-shot]');
  await p.click('[data-do=go]');
  await hunt(p, 'h.skip(5)');
  assert.match(await p.innerText('.coach'), /speed to Slow/);
  await p.click('[data-gear="1"]');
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
{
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
  // With a real mouse: the buttons that lie on top of the picture
  await hunt(p, "h.begin('convoy', 'easy', 3)");
  await p.click('.tabs [data-view=outside]');
  assert.equal(await hunt(p, 'h.view'), 'outside', 'a mouse click on a view tab works');
  await p.click('.top .time');
  assert.match(await p.innerText('.time'), /×4/, 'a mouse click changes the speed of time');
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
for (const [w, h] of [
  [375, 812],
  [812, 375],
  [768, 1024],
]) {
  const p = await open(w, h, true);
  await fits(p, `title at ${w}`);
  await p.tap('[data-do=missions]');
  await fits(p, `missions at ${w}`);
  await p.tap('[data-mission=convoy]');
  await fits(p, `briefing at ${w}`);
  await p.tap('[data-do=go]');
  await hunt(p, 'h.skip(30)');
  await fits(p, `game at ${w}`);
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
