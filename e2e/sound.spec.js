import { test, expect, devices } from '@playwright/test';

const { defaultBrowserType, ...phone } = devices['iPhone 13'];

test('the sounds and the music can be heard and do not distort', async ({ page }) => {
  await page.goto('/');
  const { sounds, songs } = await page.evaluate(async () => {
    const { MUSIC, SOUNDS } = await import('/src/soundtrack.js'), rate = 32000;
    const peak = samples => samples.reduce((max, v) => Math.max(max, Math.abs(v)), 0);
    const sounds = await Promise.all(Object.keys(SOUNDS).map(async name => {
      const context = new OfflineAudioContext(1, rate, rate);
      SOUNDS[name](context, context.destination, 0, 1);
      const samples = (await context.startRendering()).getChannelData(0);
      return { name, peak: peak(samples), end: samples.findLastIndex(v => Math.abs(v) > .01) / rate };
    }));
    const songs = await Promise.all(Object.values(MUSIC).map(async ({ name, render }) => {
      const loop = await render(rate);
      return { name, peak: peak(loop.getChannelData(0)), seconds: loop.duration };
    }));
    return { sounds, songs };
  });
  for (const { name, peak, end } of sounds) {
    expect(peak, name).toBeGreaterThan(.1);
    expect(peak, name).toBeLessThan(1);
    expect(end, name).toBeLessThan(.6);
  }
  for (const { name, peak, seconds } of songs) {
    expect(peak, name).toBeGreaterThan(.1);
    expect(peak, name).toBeLessThan(1);
    expect(seconds, name).toBeGreaterThan(20);
  }
});

test('a map plays the song its maker picked', async ({ page }) => {
  // Notes the name of each song that starts to loop, going by its length.
  await page.addInitScript(() => {
    window.loops = [];
    const { start } = AudioBufferSourceNode.prototype;
    AudioBufferSourceNode.prototype.start = function (...args) {
      if (this.context instanceof AudioContext && this.buffer.duration > 20) window.loops.push(Math.round(this.buffer.duration));
      return start.apply(this, args);
    };
  });
  const loops = () => page.evaluate(() => window.loops);
  await page.goto('/editor');
  const song = name => page.getByRole('group', { name: 'Level music' }).getByRole('button', { name }), play = page.getByRole('button', { name: /Play test/ });
  await page.getByRole('tab', { name: 'Level' }).click();
  await expect(song('Tiptoe')).toHaveAttribute('aria-pressed', 'true');
  await play.click();
  await expect.poll(loops).toEqual([53]);
  await page.getByRole('button', { name: /Edit/ }).first().click();
  await song('Wind-up waltz').click();
  await page.reload();
  await page.getByRole('tab', { name: 'Level' }).click();
  await expect(song('Wind-up waltz')).toHaveAttribute('aria-pressed', 'true');
  await play.click();
  await expect.poll(loops).toEqual([46]);
});

test('the editor plays the picked song on request, even while the game is muted', async ({ page }) => {
  // Notes each song as it starts and stops, going by its length.
  await page.addInitScript(() => {
    window.heard = [];
    for (const what of ['start', 'stop']) {
      const { [what]: original } = AudioBufferSourceNode.prototype;
      AudioBufferSourceNode.prototype[what] = function (...args) {
        if (this.context instanceof AudioContext && this.buffer.duration > 20) window.heard.push(`${what} ${Math.round(this.buffer.duration)}`);
        return original.apply(this, args);
      };
    }
  });
  const heard = () => page.evaluate(() => window.heard), song = name => page.getByRole('group', { name: 'Level music' }).getByRole('button', { name });
  await page.goto('/editor');
  await page.keyboard.press('m');
  await page.getByRole('tab', { name: 'Level' }).click();
  await song('Rainy desk').click();
  await page.getByRole('button', { name: 'Listen' }).click();
  await expect.poll(heard).toEqual([expect.stringMatching('start')]);
  await song('Wind-up waltz').click();
  await expect.poll(heard).toEqual([expect.stringMatching('start'), expect.stringMatching('stop'), 'start 46']);
  await page.getByRole('button', { name: 'Stop' }).click();
  await expect.poll(async () => (await heard()).at(-1)).toBe('stop 46');
  await song('Tiptoe').click();
  await expect(song('Tiptoe')).toHaveAttribute('aria-pressed', 'true');
  expect(await heard()).toHaveLength(4);
});

test('sound plays during a play test and stops with it', async ({ page }) => {
  await page.addInitScript(() => {
    window.audio = [];
    const Context = window.AudioContext;
    window.AudioContext = class extends Context { constructor(...args) { super(...args); window.audio.push(this); } };
  });
  const playing = () => page.evaluate(() => window.audio.some(({ state }) => state === 'running')), sound = page.getByRole('button', { name: 'Sound', exact: true });
  await page.goto('/editor');
  await page.getByRole('button', { name: 'Play test' }).click();
  await page.keyboard.press('Space');
  await expect.poll(playing).toBe(true);
  await expect(sound).toBeInViewport({ ratio: 1 });
  await page.getByRole('button', { name: 'Edit' }).click();
  await expect.poll(playing, 'the play test is over').toBe(false);
  await page.getByRole('button', { name: 'Play test' }).click();
  await expect.poll(playing).toBe(true);
  await sound.click();
  await page.getByRole('button', { name: 'Mute music' }).click();
});

test.describe('on a phone', () => {
  test.use(phone);

  test('a player sets or mutes the music and the effects apart, and the browser remembers', async ({ page }) => {
    // Counts what starts playing out loud, and leaves out what is only being prepared.
    await page.addInitScript(() => {
      window.heard = 0;
      for (const { prototype } of [AudioScheduledSourceNode, AudioBufferSourceNode]) {
        const { start } = prototype;
        prototype.start = function (...args) { if (this.context instanceof AudioContext) window.heard++; return start.apply(this, args); };
      }
    });
    const heard = () => page.evaluate(() => window.heard);
    const jump = async () => { await page.keyboard.press('Space', { delay: 60 }); await page.waitForTimeout(700); };
    const button = name => page.getByRole('button', { name }), slider = name => page.getByRole('slider', { name });
    const music = slider('Music volume'), effects = slider('Sound effects volume');
    await page.goto('/play/mind-the-margin');
    const togglePanel = () => button('Sound').and(page.locator('[popovertarget]')).tap();
    await togglePanel();
    for (const control of [music, effects]) await expect(control).toBeInViewport({ ratio: 1 });
    await togglePanel();
    await expect.poll(heard, 'the music starts').toBe(1);
    await jump();
    expect(await heard()).toBeGreaterThan(1);

    await togglePanel();
    await effects.fill('30');
    await button('Mute sound effects').tap();
    await expect(effects).toHaveValue('0');
    await expect(music).not.toHaveValue('0');
    await togglePanel();
    const before = await heard();
    await jump();
    expect(await heard()).toBe(before);

    await togglePanel();
    await button('Mute music').tap();
    await page.reload();
    await jump();
    expect(await heard()).toBe(0);
    await togglePanel();
    await button('Turn sound effects on').tap();
    await expect(effects).toHaveValue('30');
    await togglePanel();
    await jump();
    const withoutMusic = await heard();
    expect(withoutMusic).toBeGreaterThan(0);
    await togglePanel();
    await button('Turn music on').tap();
    await expect.poll(heard, 'the music starts').toBe(withoutMusic + 1);
  });
});

// Notes how loud the page is, every few milliseconds of what it plays.
const measureLoudness = (page, volumes) => page.addInitScript(volumes => {
  localStorage['margin-of-error:sound:v1'] ??= JSON.stringify(volumes);
  const { connect } = AudioNode.prototype, meters = new Map();
  AudioNode.prototype.connect = function (to, ...rest) {
    if (to instanceof AudioDestinationNode && this.context instanceof AudioContext) {
      if (!meters.has(to)) meters.set(to, new AnalyserNode(this.context, { fftSize: 2048 }));
      connect.call(this, meters.get(to));
    }
    return connect.call(this, to, ...rest);
  };
  window.loudness = () => Math.max(0, ...[...meters.values()].filter(({ context }) => context.state === 'running').flatMap(meter => { const heard = new Float32Array(2048); meter.getFloatTimeDomainData(heard); return [...heard].map(Math.abs); }));
}, volumes);

test('M silences the music and the effects at once, and brings back what was on', async ({ page }) => {
  await measureLoudness(page, { music: { volume: 100 }, effects: { volume: 40 } });
  const loudness = () => page.evaluate(() => window.loudness()), slider = name => page.getByRole('slider', { name });
  const button = page.getByRole('button', { name: 'Sound', exact: true });
  const volumes = async (music, effects) => { await expect(slider('Music volume')).toHaveValue(music); await expect(slider('Sound effects volume')).toHaveValue(effects); };
  await page.goto('/play/mind-the-margin');
  await page.keyboard.press('Space');
  await expect.poll(loudness).toBeGreaterThan(.02);
  await page.keyboard.press('Space');
  await page.keyboard.press('m');
  await page.waitForTimeout(100);
  expect(await loudness()).toBe(0);
  await button.click();
  await volumes('0', '0');
  await page.keyboard.press('m');
  await volumes('100', '40');
  await expect.poll(loudness).toBeGreaterThan(.02);
  for (const keys of ['Control+m', 'Alt+m', 'Meta+m']) await page.keyboard.press(keys);
  await volumes('100', '40');
  await page.keyboard.down('m'); await page.keyboard.down('m'); await page.keyboard.up('m');
  await volumes('0', '0');
  // Turning one on by hand leaves the other muted, and M returns to that. The browser remembers what M silenced.
  await page.getByRole('button', { name: 'Turn music on' }).click();
  await volumes('100', '0');
  await page.keyboard.press('m');
  await volumes('0', '0');
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('margin-of-error:sound:v1')))).toMatchObject({ silenced: true, music: { volume: 100, muted: false }, effects: { volume: 40, muted: true } });
});

test('M types in a level’s name', async ({ page }) => {
  await page.goto('/editor');
  const title = page.getByRole('textbox', { name: 'Level title' });
  await title.fill('');
  await title.press('m');
  await expect(title).toHaveValue('m');
  await page.getByRole('button', { name: 'Play test' }).click();
  await page.getByRole('button', { name: 'Sound', exact: true }).click();
  await expect(page.getByRole('slider', { name: 'Music volume' })).not.toHaveValue('0');
});

test('another window or tab silences the game until the player asks to hear it there', async ({ page }) => {
  await measureLoudness(page, { music: { volume: 100 }, effects: { volume: 40 } });
  const loudness = () => page.evaluate(() => window.loudness()), choice = page.getByRole('checkbox', { name: 'Play sound in background' });
  const silent = async why => { await page.waitForTimeout(150); expect(await loudness(), why).toBe(0); };
  const heard = why => expect.poll(loudness, why).toBeGreaterThan(0);
  // Playwright's pages always have the focus and can always be seen.
  const use = where => page.evaluate(where => {
    const hidden = where === 'another tab';
    document.hasFocus = () => where === 'this window';
    if (hidden !== document.hidden) { Object.defineProperty(document, 'hidden', { value: hidden, configurable: true }); document.dispatchEvent(new Event('visibilitychange')); }
    window.dispatchEvent(new Event(where === 'this window' ? 'focus' : 'blur'));
  }, where);
  await page.goto('/play/mind-the-margin');
  await page.keyboard.press('Space');
  await heard();
  await use('another window'); await silent('off to begin with');
  await use('this window'); await heard('back with the window');
  await use('another tab'); await silent('nothing from a hidden tab');
  await use('this window'); await heard();

  await page.getByRole('button', { name: 'Sound', exact: true }).focus(); await page.keyboard.press('Enter');
  await expect(choice).not.toBeChecked();
  await choice.focus(); await page.keyboard.press('Space'); await page.keyboard.press('Escape');
  await page.reload();
  await page.keyboard.press('Space');
  await heard();
  await use('another window'); await page.waitForTimeout(150); await heard('the browser remembers');
  await use('another tab'); await page.waitForTimeout(150); await heard();
  await use('another window');
  await page.keyboard.press('m'); await silent('muted wins');
});
