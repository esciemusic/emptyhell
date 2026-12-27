import { test, expect } from '@playwright/test';

test('EMPTYHELL boots and exposes the playable shell', async ({ page }, testInfo) => {
  // This test drives the full pointer-lock lifecycle (lock, map release,
  // relock, Escape pause) on top of world generation and three full-page
  // screenshots. Its own bounded waits (world-ready, lock acquire/release,
  // Escape retries) legitimately sum past the config's 30s per-test
  // timeout on CI, so give this one test a budget that fits its waits.
  // Assertions are unchanged.
  test.setTimeout(120000);
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto('http://127.0.0.1:4173/', { waitUntil: 'networkidle' });
  await expect(page.locator('canvas')).toBeVisible();
  await expect(page.locator('#loading')).toHaveClass(/hidden/, { timeout: 3000 });
  await expect(page.locator('#hud')).toContainText('WASD MOVE');
  await expect(page.locator('#objective-hud')).toContainText('OBJECTIVE');
  await expect(page.locator('#objective-title')).not.toBeEmpty();
  expect(errors).toEqual([]);
  await page.screenshot({ path: 'test-results/emptyhell-spawn.png', fullPage: true });

  // Desktop: enter pointer lock first. Opening the map exits pointer lock on
  // purpose and must not stack the pause screen underneath the map.
  // Pointer lock is async and CI timing varies (plus Chrome enforces a
  // re-lock cooldown after exit), so poll/retry acquiring it with generous
  // waits instead of assuming one click lands immediately.
  const isDesktop = testInfo.project.name !== 'mobile';
  const acquirePointerLock = async () => {
    for (let attempt = 0; attempt < 6; attempt++) {
      if (await page.evaluate(() => document.pointerLockElement !== null)) return;
      await page.locator('canvas').click();
      try {
        await page.waitForFunction(() => document.pointerLockElement !== null, null, { timeout: 5000 });
        return;
      } catch {
        // Lock request rejected/pending (cooldown or slow CI): settle, retry.
        await page.waitForTimeout(1600);
      }
    }
    await page.waitForFunction(() => document.pointerLockElement !== null, null, { timeout: 15000 });
  };
  if (isDesktop) {
    await page.waitForFunction(() => window.__emptyhellWorldReady === true, null, { timeout: 30000 });
    await acquirePointerLock();
  }
  await page.keyboard.press('m');
  await expect(page.locator('#map-overlay')).not.toHaveClass(/hidden/, { timeout: 10000 });
  await expect(page.locator('#map-overlay')).toContainText('PARC-EXTENSION');
  // The deliberate release must complete (and not auto-pause) under the map.
  if (isDesktop) {
    await page.waitForFunction(() => document.pointerLockElement === null, null, { timeout: 15000 });
  }
  await page.waitForTimeout(500);
  await expect(page.locator('#pause')).toHaveClass(/hidden/);
  await page.screenshot({ path: 'test-results/emptyhell-map.png', fullPage: true });

  // Close with M, not Escape: while pointer-locked the browser consumes
  // Escape to exit the lock, so the page may never see that keydown and the
  // map would stay open. Closing must return to the game, not land on pause,
  // and relocking must work again.
  await page.keyboard.press('m');
  await expect(page.locator('#map-overlay')).toHaveClass(/hidden/, { timeout: 10000 });
  await page.waitForTimeout(500);
  await expect(page.locator('#pause')).toHaveClass(/hidden/);
  if (isDesktop) {
    await acquirePointerLock();
    await expect(page.locator('#pause')).toHaveClass(/hidden/);
  }

  // Escape: if locked, the browser may consume it to exit the lock (which
  // auto-pauses); if not, the page handler toggles pause. Either path must
  // end on the pause screen — retry once after the lock state settles.
  for (let attempt = 0; attempt < 3; attempt++) {
    await page.keyboard.press('Escape');
    try {
      await expect(page.locator('#pause')).not.toHaveClass(/hidden/, { timeout: 4000 });
      break;
    } catch {
      if (attempt === 2) throw new Error('pause screen did not appear after Escape');
      await page.waitForTimeout(1600);
    }
  }
  await page.screenshot({ path: 'test-results/emptyhell-pause.png', fullPage: true });
});

test('EMPTYHELL accepts movement input without crashing the render shell', async ({ page }, testInfo) => {
  // On the mobile project the touch-look overlay covers the canvas centre, so a
  // canvas click can never land; touch movement is covered by the mobile-controls test.
  test.skip(testInfo.project.name === 'mobile', 'keyboard movement is a desktop-input path');
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto('http://127.0.0.1:4173/', { waitUntil: 'networkidle' });
  await page.locator('canvas').click();
  await page.keyboard.down('w');
  await page.waitForTimeout(500);
  await page.keyboard.up('w');
  await expect(page.locator('canvas')).toBeVisible();
  await page.waitForTimeout(250);
  expect(errors).toEqual([]);
});

test('EMPTYHELL exposes the first discovery state', async ({ page }) => {
  await page.goto('http://127.0.0.1:4173/', { waitUntil: 'networkidle' });
  await expect(page.locator('#world-status')).toContainText('SIGNALS 0 / 3');
  await expect(page.locator('#world-status')).toContainText('WORLD STATE ACTIVE');
});


test('EMPTYHELL persists the first discovery objective state', async ({ page }) => {
  await page.goto('http://127.0.0.1:4173/', { waitUntil: 'networkidle' });
  await page.evaluate(() => localStorage.setItem('emptyhell.discovery.v1', JSON.stringify(['north','east','rail'])));
  await page.reload({ waitUntil: 'networkidle' });
  await expect(page.locator('#world-status')).toContainText('SIGNALS 3 / 3');
  await expect(page.locator('#world-status')).toContainText('ROUTE OPEN');
});


test('EMPTYHELL restores completed transmission progression', async ({ page }) => {
  await page.goto('http://127.0.0.1:4173/', { waitUntil: 'networkidle' });
  await page.evaluate(() => localStorage.setItem('emptyhell.transmission.v1', 'complete'));
  await page.reload({ waitUntil: 'networkidle' });
  await expect(page.locator('#world-status')).toContainText('TRANSMISSION');
  await expect(page.locator('#world-status')).toContainText('ENCOUNTER ACTIVE');
});

test('EMPTYHELL restores completed encounter progression', async ({ page }) => {
  await page.goto('http://127.0.0.1:4173/', { waitUntil: 'networkidle' });
  await page.evaluate(() => localStorage.setItem('emptyhell.encounter.v1', 'complete'));
  await page.reload({ waitUntil: 'networkidle' });
  await expect(page.locator('#world-status')).toContainText('ENCOUNTER COMPLETE');
});


test('EMPTYHELL restores the physical path unlock', async ({ page }) => {
  await page.goto('http://127.0.0.1:4173/', { waitUntil: 'networkidle' });
  await page.evaluate(() => localStorage.setItem('emptyhell.door.v1', 'open'));
  await page.reload({ waitUntil: 'networkidle' });
  await expect(page.locator('#world-status')).toContainText('PATH OPEN');
});


test('EMPTYHELL restores the first post-path fragment state', async ({ page }) => {
  await page.goto('http://127.0.0.1:4173/', { waitUntil: 'networkidle' });
  await page.evaluate(() => localStorage.setItem('emptyhell.fragment.v1', 'found'));
  await page.reload({ waitUntil: 'networkidle' });
  await expect(page.locator('#world-status')).toContainText('FRAGMENT FOUND');
});


test('EMPTYHELL restores the signal trail progression', async ({ page }) => {
  await page.goto('http://127.0.0.1:4173/', { waitUntil: 'networkidle' });
  await page.evaluate(() => localStorage.setItem('emptyhell.trail.v1', 'reached'));
  await page.reload({ waitUntil: 'networkidle' });
  await expect(page.locator('#world-status')).toContainText('SIGNAL TRAIL COMPLETE');
});


test('EMPTYHELL restores the local power reaction', async ({ page }) => {
  await page.goto('http://127.0.0.1:4173/', { waitUntil: 'networkidle' });
  await page.evaluate(() => localStorage.setItem('emptyhell.power.v1', 'restored'));
  await page.reload({ waitUntil: 'networkidle' });
  await expect(page.locator('#world-status')).toContainText('POWER RESTORED');
});


test('EMPTYHELL keeps restored power visible after reload', async ({ page }) => {
  await page.goto('http://127.0.0.1:4173/', { waitUntil: 'networkidle' });
  await page.evaluate(() => localStorage.setItem('emptyhell.power.v1', 'restored'));
  await page.reload({ waitUntil: 'networkidle' });
  await expect(page.locator('#world-status')).toContainText('POWER RESTORED');
});


test('EMPTYHELL exposes powered access after restoration', async ({ page }) => {
  await page.goto('http://127.0.0.1:4173/', { waitUntil: 'networkidle' });
  await page.evaluate(() => localStorage.setItem('emptyhell.power.v1', 'restored'));
  await page.reload({ waitUntil: 'networkidle' });
  await page.keyboard.press('KeyE');
  await expect(page.locator('#world-status')).toContainText('POWER RESTORED');
});


test('EMPTYHELL preserves powered access after reload', async ({ page }) => {
  await page.goto('http://127.0.0.1:4173/', { waitUntil: 'networkidle' });
  await page.evaluate(() => {
    localStorage.setItem('emptyhell.power.v1', 'restored');
    localStorage.setItem('emptyhell.access.v1', 'open');
  });
  await page.reload({ waitUntil: 'networkidle' });
  await expect(page.locator('#world-status')).toContainText('ACCESS OPEN');
});


test('EMPTYHELL restores the deeper chamber signal state', async ({ page }) => {
  await page.goto('http://127.0.0.1:4173/', { waitUntil: 'networkidle' });
  await page.evaluate(() => {
    localStorage.setItem('emptyhell.power.v1', 'restored');
    localStorage.setItem('emptyhell.access.v1', 'open');
    localStorage.setItem('emptyhell.chamber.v1', 'heard');
  });
  await page.reload({ waitUntil: 'networkidle' });
  await expect(page.locator('#world-status')).toContainText('SIGNAL MOVED DEEPER');
});


test('EMPTYHELL loads the verified source building geometry', async ({ page }) => {
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto('http://127.0.0.1:4173/', { waitUntil: 'networkidle' });
  await page.waitForFunction(() => window.__emptyhellBuildingsLoaded === 128);
  expect(await page.evaluate(() => window.__emptyhellBuildingsLoaded)).toBe(128);
  expect(errors).toEqual([]);
});


test('EMPTYHELL boots cleanly at the deepest persisted progression state', async ({ page }) => {
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto('http://127.0.0.1:4173/', { waitUntil: 'networkidle' });
  await page.evaluate(() => {
    localStorage.setItem('emptyhell.discovery.v1', JSON.stringify(['north','east','rail']));
    localStorage.setItem('emptyhell.route.v1', 'reached');
    localStorage.setItem('emptyhell.transmission.v1', 'complete');
    localStorage.setItem('emptyhell.encounter.v1', 'complete');
    localStorage.setItem('emptyhell.door.v1', 'open');
    localStorage.setItem('emptyhell.fragment.v1', 'found');
    localStorage.setItem('emptyhell.trail.v1', 'reached');
    localStorage.setItem('emptyhell.power.v1', 'restored');
    localStorage.setItem('emptyhell.access.v1', 'open');
    localStorage.setItem('emptyhell.chamber.v1', 'heard');
  });
  await page.reload({ waitUntil: 'networkidle' });
  await expect(page.locator('#world-status')).toContainText('SIGNALS 3 / 3');
  await expect(page.locator('#world-status')).toContainText('SIGNAL MOVED DEEPER');
  expect(errors).toEqual([]);
});


test('EMPTYHELL restores the descent layer after chamber progression', async ({ page }) => {
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto('http://127.0.0.1:4173/', { waitUntil: 'networkidle' });
  await page.evaluate(() => {
    localStorage.setItem('emptyhell.power.v1', 'restored');
    localStorage.setItem('emptyhell.access.v1', 'open');
    localStorage.setItem('emptyhell.chamber.v1', 'heard');
    localStorage.setItem('emptyhell.descent.v1', 'open');
  });
  await page.reload({ waitUntil: 'networkidle' });
  await expect(page.locator('#world-status')).toContainText('DESCENT OPEN');
  expect(errors).toEqual([]);
});


test('EMPTYHELL restores the playable sublevel position', async ({ page }) => {
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto('http://127.0.0.1:4173/', { waitUntil: 'networkidle' });
  await page.evaluate(() => {
    localStorage.setItem('emptyhell.power.v1', 'restored');
    localStorage.setItem('emptyhell.access.v1', 'open');
    localStorage.setItem('emptyhell.chamber.v1', 'heard');
    localStorage.setItem('emptyhell.descent.v1', 'open');
    localStorage.setItem('emptyhell.sublevel.v1', 'entered');
  });
  await page.reload({ waitUntil: 'networkidle' });
  await expect(page.locator('#world-status')).toContainText('SIGNAL BELOW');
  expect(errors).toEqual([]);
});


test('EMPTYHELL restores lower signal state and opens the physical gate', async ({ page }) => {
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto('http://127.0.0.1:4173/', { waitUntil: 'networkidle' });
  await page.evaluate(() => {
    localStorage.setItem('emptyhell.power.v1', 'restored');
    localStorage.setItem('emptyhell.access.v1', 'open');
    localStorage.setItem('emptyhell.chamber.v1', 'heard');
    localStorage.setItem('emptyhell.descent.v1', 'open');
    localStorage.setItem('emptyhell.sublevel.v1', 'entered');
    localStorage.setItem('emptyhell.lower-signal.v1', 'heard');
  });
  await page.reload({ waitUntil: 'networkidle' });
  await expect(page.locator('#world-status')).toContainText('SIGNAL ANSWERED');
  expect(errors).toEqual([]);
});


test('EMPTYHELL reaches world-ready state before hiding initialization', async ({ page }) => {
  await page.goto('http://127.0.0.1:4173/', { waitUntil: 'networkidle' });
  await page.waitForFunction(() => window.__emptyhellWorldReady === true);
  await expect(page.locator('#loading')).toHaveClass(/hidden/, { timeout: 3000 });
  expect(await page.evaluate(() => window.__emptyhellBuildingsLoaded)).toBe(128);
});

test('EMPTYHELL mobile controls are usable and pause-safe', async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto('http://127.0.0.1:4173/', { waitUntil: 'networkidle' });
  await page.waitForFunction(() => window.__emptyhellWorldReady === true);
  await expect(page.locator('#mobile-controls')).toBeVisible();
  await expect(page.locator('#touch-stick')).toBeVisible();
  await expect(page.locator('#touch-pause')).toBeVisible();
  await expect(page.locator('#touch-stick')).toBeVisible();
  await expect(page.locator('#touch-map')).toBeVisible();
  await page.locator('#touch-pause').tap();
  await expect(page.locator('#pause')).not.toHaveClass(/hidden/);
  await expect(page.locator('#mobile-controls')).toHaveCSS('visibility', 'hidden');
  await page.locator('#resume').tap();
  await expect(page.locator('#pause')).toHaveClass(/hidden/);
  await expect(page.locator('#mobile-controls')).toHaveCSS('visibility', 'visible');
  expect(errors).toEqual([]);
  await context.close();
});


test('EMPTYHELL exposes a live world clock and routine NPC', async ({ page }) => {
  await page.goto('http://127.0.0.1:4173/', { waitUntil: 'networkidle' });
  await page.waitForFunction(() => window.__emptyhellWorldReady === true);
  await page.waitForFunction(() => window.__emptyhellRoutineNpcReady === true);
    await expect(page.locator('#world-clock')).toHaveText(/\d{2}:\d{2}/);
  expect(await page.evaluate(() => window.__emptyhellRoutineNpcReady)).toBe(true);
});

test('EMPTYHELL routine NPC exposes bounded awareness state', async ({ page }) => {
  await page.goto('http://127.0.0.1:4173/', { waitUntil: 'networkidle' });
  await page.waitForFunction(() => window.__emptyhellWorldReady === true);
  await page.waitForFunction(() => window.__emptyhellRoutineNpcReady === true);
  await page.waitForFunction(() => window.__emptyhellRoutineNpcAwarenessReady === true);
  const awareness = await page.evaluate(() => window.__emptyhellRoutineNpcAwareness);
  expect(awareness).toHaveProperty('seen');
  expect(awareness).toHaveProperty('knowledge');
  expect(Array.isArray(awareness.knowledge)).toBe(true);
});

test('EMPTYHELL pauses world time with the game', async ({ page }) => {
  await page.goto('http://127.0.0.1:4173/', { waitUntil: 'networkidle' });
  await page.waitForFunction(() => window.__emptyhellWorldReady === true);
  const before = await page.locator('#world-clock').textContent();
  await page.keyboard.press('Escape');
  await expect(page.locator('#pause')).not.toHaveClass(/hidden/);
  await page.waitForTimeout(1200);
  const duringPause = await page.locator('#world-clock').textContent();
  expect(duringPause).toBe(before);
  await page.keyboard.press('Escape');
  await expect(page.locator('#pause')).toHaveClass(/hidden/);
});

test('EMPTYHELL keyboard focus remains visible for core controls', async ({ page }) => {
  await page.goto('http://127.0.0.1:4173/', { waitUntil: 'networkidle' });
  await page.keyboard.press('Escape');
  await page.locator('#resume').focus();
  await expect(page.locator('#resume')).toBeFocused();
});

test('EMPTYHELL procedural sound controls mute, persist, and stay asset-free', async ({ page }) => {
  test.setTimeout(120000);
  const errors = [];
  const audioRequests = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('request', request => {
    if (/\.(mp3|wav|ogg|m4a|flac)(\?|$)/i.test(request.url())) audioRequests.push(request.url());
  });
  await page.goto('http://127.0.0.1:4173/', { waitUntil: 'networkidle' });
  await page.waitForFunction(() => window.__emptyhellWorldReady === true);
  await page.keyboard.press('Escape');
  await expect(page.locator('#pause')).not.toHaveClass(/hidden/);
  await expect(page.locator('#audio-mute')).toHaveText('SOUND ON');
  await page.locator('#audio-mute').click();
  await expect(page.locator('#audio-mute')).toHaveText('SOUND OFF');
  await expect(page.locator('#audio-mute')).toHaveAttribute('aria-pressed', 'true');
  await page.locator('#audio-volume').evaluate(el => { el.value = '40'; el.dispatchEvent(new Event('input', { bubbles: true })); });
  await expect(page.locator('#audio-mute')).toHaveText('SOUND ON');
  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('emptyhell.audio.v1')));
  expect(saved.volume).toBeCloseTo(0.4, 5);
  expect(saved.muted).toBe(false);
  const started = await page.evaluate(() => window.__emptyhellAudio.started);
  expect(started).toBe(true);
  expect(audioRequests).toEqual([]);
  expect(errors).toEqual([]);
});
