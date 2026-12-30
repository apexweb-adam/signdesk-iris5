import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { LIVE_TEXT } from '../tests/contract-server.ts';

const customer = (page: Page) => page.getByRole('region', { name: 'Customer' });
const staff = (page: Page) => page.getByRole('region', { name: /Pharmacist|Front desk|Station staff/ });

/** WCAG 2.2 A, AA and AAA contrast, no exceptions, and nothing wider than the screen. */
async function check(page: Page) {
  const { violations } = await new AxeBuilder({ page }).options({ rules: { 'color-contrast-enhanced': { enabled: true } } }).analyze();
  expect(violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target).join(' | ')}`)).toEqual([]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
}

test('one click from landing to a request card, then a giant reply', async ({ page }, info) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => message.type() === 'error' && errors.push(message.text()));
  await page.goto('/');
  await check(page);
  await page.screenshot({ path: info.outputPath('1-start.png'), fullPage: true });

  const started = Date.now();
  await page.getByRole('button', { name: /Refill before it runs out/ }).click();
  await expect(page.getByRole('heading', { name: 'Is this what you signed?' })).toBeVisible();
  expect(Date.now() - started).toBeLessThan(10_000);
  await expect(staff(page).getByText('penicillin')).toHaveCount(0);
  await check(page);
  await page.screenshot({ path: info.outputPath('2-confirm.png'), fullPage: true });

  await page.getByRole('button', { name: 'Yes, show staff' }).click();
  await expect(staff(page).getByRole('heading', { name: 'Refill or supply' })).toBeInViewport();
  await check(page);
  await page.screenshot({ path: info.outputPath('3-card.png'), fullPage: true });

  await staff(page).getByRole('button', { name: /ready in 20 minutes/ }).click();
  await expect(customer(page).locator('.giant').first()).toBeInViewport();
  await check(page);
  await page.screenshot({ path: info.outputPath('4-reply.png'), fullPage: true });
  await customer(page).getByRole('button', { name: 'Show full screen' }).click();
  await check(page);
  await page.screenshot({ path: info.outputPath('5-full.png') });
  await page.getByRole('button', { name: 'Close' }).click();
  await staff(page).getByRole('button', { name: 'What is your date of birth?' }).click();
  await customer(page).getByRole('button', { name: 'Type instead' }).click();
  await customer(page).getByLabel('Type to staff').fill('May 4, 1988');
  await customer(page).getByRole('button', { name: 'Show staff' }).click();
  const card = staff(page).getByRole('article', { name: 'Request card' });
  await expect(card.getByText('May 4, 1988')).toBeVisible();
  await expect(card.locator('q', { hasText: "I'm allergic to penicillin." })).toBeVisible();
  await expect(card.locator('mark', { hasText: 'penicillin' })).toBeVisible();
  await staff(page).getByRole('button', { name: 'End visit and erase' }).click();
  await expect(page.getByText('penicillin')).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('every scenario and card works', async ({ page }, info) => {
  await page.goto('/');
  for (const [name, heading] of [['Check in with a symptom', 'Appointment'], ['Missed the announcement', 'General request']] as const) {
    await page.getByRole('button', { name: new RegExp(name) }).click();
    await page.getByRole('button', { name: 'Yes, show staff' }).click();
    await expect(staff(page).getByRole('heading', { name: heading })).toBeVisible();
    await check(page);
    await page.screenshot({ path: info.outputPath(`${heading.slice(0, 5)}.png`), fullPage: true });
    await page.getByRole('button', { name: 'End visit and erase' }).click();
  }
  await customer(page).getByRole('button', { name: 'Emergency' }).click();
  await expect(staff(page).getByRole('article', { name: 'Request card' })).toHaveClass(/emergency/);
  await check(page);
});

test('a rejected translation is erased when nobody stays', async ({ page }) => {
  await page.clock.install();
  await page.goto('/');
  await page.getByRole('button', { name: /Check in with a symptom/ }).click();
  await page.getByRole('button', { name: 'No, sign again' }).click();
  await page.getByRole('button', { name: 'API inspector' }).click();
  await expect(page.getByText('/v1/sign/translations').first()).toBeVisible();
  // The page scrolls by itself, for example when it shows a reply. That is not a person.
  await page.clock.fastForward('04:00');
  await page.evaluate(() => new Promise<void>((done) => {
    addEventListener('scroll', () => done(), { capture: true, once: true });
    document.body.dispatchEvent(new Event('scroll', { bubbles: true }));
  }));
  await page.clock.fastForward('01:30');
  await expect(page.getByText('This visit will be erased in')).toBeVisible();
  // A hand on the wheel is, but it does not answer the question: it only gets the full minute again.
  await page.mouse.wheel(0, 40);
  await expect(page.getByText(/erased in (59|60) seconds/)).toBeVisible();
  await page.getByRole('button', { name: 'I am still here' }).click();
  await expect(page.locator('dialog.idle')).toHaveCount(0);
  await page.clock.fastForward('05:30');
  await expect(page.getByText('This visit will be erased in')).toBeVisible();
  await page.clock.fastForward('01:00');
  await expect(page.getByText('No calls yet.')).toBeVisible();
});

test('the erase warning shows above a full-screen reply, and no press goes through it', async ({ page }, info) => {
  const phone = info.project.name === 'phone';
  await page.clock.install();
  await page.goto('/');
  await page.getByRole('button', { name: /Refill before it runs out/ }).click();
  await page.getByRole('button', { name: 'Yes, show staff' }).click();
  await staff(page).getByRole('button', { name: /ready in 20 minutes/ }).click();
  await page.evaluate(() => {
    const pressed: string[] = [];
    Object.assign(window, { pressed });
    addEventListener('click', ({ target }) => pressed.push((target as Element).closest('button')?.textContent ?? 'no button'), true);
  });
  const pressed = () => page.evaluate(() => (window as unknown as { pressed: string[] }).pressed.splice(0));
  const still = page.getByRole('button', { name: 'I am still here' });
  const warn = async () => {
    await page.clock.fastForward('05:30');
    await expect(still).toBeFocused();
  };
  // Longer than the one-second countdown step, so a step always falls inside the press.
  const longPress = async (x: number, y: number) => {
    if (!phone) {
      await page.mouse.move(x, y);
      await page.mouse.down();
      await page.waitForTimeout(1200);
      await page.mouse.up();
      return;
    }
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
    await page.waitForTimeout(1200);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  };
  // A long touch may be no click, and then the question stays open.
  const answerIfAsked = async () => {
    await page.waitForTimeout(500);
    if (await still.count()) await still.click();
  };
  const middle = async () => {
    const box = (await still.boundingBox())!;
    return [box.x + box.width * 0.75, box.y + box.height / 2] as const;
  };

  await warn();
  await still.click();
  await expect(still).toHaveCount(0);
  expect(await pressed()).toEqual(['I am still here']);
  // The bar covers the customer's own buttons, Emergency among them.
  await warn();
  const { height } = page.viewportSize()!;
  await longPress(phone ? 76 : 125, height - 60);
  await answerIfAsked();
  await expect(still).toHaveCount(0);
  // The second tap of a double tap, let go when the warning is gone.
  await warn();
  const [x, y] = [phone ? 76 : 125, height - 60];
  await still.click();
  await page.waitForTimeout(150);
  await longPress(x, y);
  await expect(still).toHaveCount(0);
  await expect(staff(page).getByRole('article', { name: 'Request card' })).not.toHaveClass(/emergency/);
  expect((await pressed()).filter((name) => !['I am still here', 'no button'].includes(name))).toEqual([]);

  await customer(page).getByRole('button', { name: 'Show full screen' }).click();
  const inReply = page.getByRole('button', { name: 'Turn around' });
  // A recorded reply has an ASL video, and the dialog focuses it first.
  const replyVideo = page.locator('dialog.full video');
  await expect(replyVideo).toBeFocused();
  await pressed();
  await warn();
  await check(page);
  await longPress(...await middle());
  await answerIfAsked();
  await expect(still).toHaveCount(0);
  // Held keys repeat, and the focus goes back to the button below.
  for (const key of ['Enter', 'Space', 'Escape']) {
    await warn();
    for (let i = 0; i < 4; i++) {
      await page.keyboard.down(key);
      await page.waitForTimeout(350);
    }
    await page.keyboard.up(key);
    await expect(still, `released ${key}`).toHaveCount(0);
    await expect(replyVideo, `after ${key}`).toBeFocused();
  }
  expect((await pressed()).filter((name) => name !== 'I am still here')).toEqual([]);
  // Back on Android closes the dialog without a key.
  await warn();
  await page.evaluate(() => document.querySelector<HTMLDialogElement>('dialog.idle')!.close());
  await expect(page.locator('dialog.idle')).toHaveCount(0);
  // Past the old deadline, and short of the next warning at five minutes.
  await page.clock.fastForward('04:00');
  await expect(inReply).toBeVisible();

  await page.clock.fastForward('06:30');
  await expect(page.getByText('penicillin')).toHaveCount(0);
  await expect(inReply).toHaveCount(0);
});

test('a switch or screen reader answers the warning and is never locked out', async ({ page }) => {
  await page.clock.install();
  await page.goto('/');
  // Enter ends the pick stage while the key is still down.
  await page.getByRole('button', { name: /Refill before it runs out/ }).focus();
  await page.keyboard.press('Enter', { delay: 200 });
  await page.getByRole('button', { name: 'Yes, show staff' }).click();
  const still = page.getByRole('button', { name: 'I am still here' });
  const click = (button: ReturnType<typeof page.getByRole>) => button.evaluate((element: HTMLElement) => element.click());
  await page.clock.fastForward('05:30');
  await expect(still).toBeFocused();
  await click(still);
  await expect(page.locator('dialog.idle')).toHaveCount(0);
  await expect(page.getByText('penicillin').first()).toBeVisible();
  // The tablet sleeps, and a wheel wakes it: only the clock moves, no timer runs.
  await page.clock.setFixedTime(await page.evaluate(() => Date.now() + 7 * 60_000));
  await page.mouse.wheel(0, 40);
  await expect(page.getByText('penicillin')).toHaveCount(0);
  await click(customer(page).getByRole('button', { name: 'Emergency' }));
  await expect(staff(page).getByRole('article', { name: 'Request card' })).toHaveClass(/emergency/);
});

/** Longer than the repeat delay of a keyboard. */
async function holdSpace(page: Page) {
  for (let i = 0; i < 6; i++) {
    await page.keyboard.down('Space');
    await page.waitForTimeout(120);
  }
  await page.keyboard.up('Space');
}

test('a held second Space on the warning does not send the last reply again', async ({ page }) => {
  await page.clock.install();
  await page.goto('/');
  await page.getByRole('button', { name: /Refill before it runs out/ }).click();
  await page.getByRole('button', { name: 'Yes, show staff' }).click();
  const reply = staff(page).getByRole('button', { name: /ready in 20 minutes/ });
  await reply.click();
  await expect(page.getByText('Conversation (2)')).toBeVisible();
  await reply.focus();
  await page.clock.fastForward('05:30');
  await expect(page.getByRole('button', { name: 'I am still here' })).toBeFocused();
  await page.keyboard.press('Space');
  await page.waitForTimeout(100);
  await holdSpace(page);
  await expect(page.locator('dialog.idle')).toHaveCount(0);
  await expect(reply).toBeFocused();
  await page.waitForTimeout(300);
  await expect(page.getByText('Conversation (2)')).toBeVisible();
});

test('a held Space that wakes an overdue kiosk presses nothing on the fresh screen', async ({ page }) => {
  await page.clock.install();
  await page.goto('/');
  await page.getByRole('button', { name: /Refill before it runs out/ }).click();
  await page.getByRole('button', { name: 'Yes, show staff' }).click();
  await expect(page.getByText('penicillin').first()).toBeVisible();
  await page.getByRole('button', { name: 'API inspector' }).focus();
  await page.clock.setFixedTime(await page.evaluate(() => Date.now() + 7 * 60_000));
  await holdSpace(page);
  await expect(page.getByText('penicillin')).toHaveCount(0);
  await expect(page.getByText('No calls yet.')).toHaveCount(0);
});

test('demo mode never invents a translation for a camera clip', async ({ page }, info) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Use the camera' }).click();
  await page.getByRole('button', { name: 'Turn on the camera' }).click();
  await expect(page.getByRole('button', { name: 'Start signing' })).toBeVisible();
  await check(page);
  await page.screenshot({ path: info.outputPath('camera.png'), fullPage: true });
  await page.getByRole('button', { name: 'Start signing' }).click();
  await expect(page.locator('p.count')).toHaveText('3');
  await page.getByRole('button', { name: 'I am done signing' }).click({ timeout: 10_000 });
  await expect(page.getByRole('heading', { name: 'This clip needs live IRIS 5' })).toBeVisible();
  await check(page);
});

test('live: camera clip, upload, ASL reply and inspector', async ({ page }, info) => {
  await page.goto('http://127.0.0.1:4802/');
  await expect(page.getByRole('button', { name: 'Live IRIS 5' })).toBeVisible();
  await page.getByRole('button', { name: 'Use the camera' }).click();
  await page.getByRole('button', { name: 'Turn on the camera' }).click();
  await page.getByRole('button', { name: 'Start signing' }).click();
  await page.waitForTimeout(4500);
  await page.getByRole('button', { name: 'I am done signing' }).click();
  await expect(page.getByText('Translated by IRIS 5')).toBeVisible({ timeout: 15_000 });
  await page.getByRole('button', { name: 'Yes, show staff' }).click();
  await expect(staff(page).locator('.said')).toHaveText(LIVE_TEXT);

  await staff(page).getByLabel('Or type a short reply').fill('Your refill is ready.');
  await staff(page).getByRole('button', { name: 'Show the customer' }).click();
  await expect(customer(page).locator('.reply-card video')).toBeAttached({ timeout: 15_000 });

  await customer(page).getByRole('button', { name: 'Sign my answer' }).click();
  await page.getByRole('button', { name: 'Upload a video' }).click();
  await page.getByLabel('Choose an ASL video').setInputFiles('public/samples/real-book.mp4');
  await expect(page.getByRole('button', { name: 'Yes, show staff' })).toBeVisible({ timeout: 15_000 });

  await page.getByRole('button', { name: 'API inspector' }).click();
  const inspector = page.getByRole('complementary', { name: 'API inspector' });
  await expect(inspector.getByText('Simulated', { exact: true })).toHaveCount(0);
  await inspector.locator('summary', { hasText: 'POST /v1/sign/translations' }).first().click();
  await expect(inspector.getByText(/"model": "iris\.5\.glance"/).first()).toBeVisible();
  await expect(inspector.getByText(/base64 video/).first()).toBeVisible();
  await check(page);
  await page.screenshot({ path: info.outputPath('inspector.png') });
  await page.keyboard.press('Escape');
  await expect(inspector).toBeHidden();
  await expect(page.getByRole('button', { name: 'API inspector' })).toBeFocused();

  // Staff wait while the customer checks the words, and an erased visit stays erased.
  await expect(staff(page).getByLabel('Or type a short reply')).toBeDisabled();
  await page.getByRole('button', { name: 'Yes, show staff' }).click();
  await staff(page).getByLabel('Or type a short reply').fill('Please wait.');
  await staff(page).getByRole('button', { name: 'Show the customer' }).click();
  await staff(page).getByRole('button', { name: 'End visit and erase' }).click();
  await page.waitForTimeout(2500);
  await page.getByRole('button', { name: 'API inspector' }).click();
  await expect(page.getByText('No calls yet.')).toBeVisible();
});

test('customer screen follows the desk in a second window', async ({ page, context }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'I want an interpreter' }).click();
  await staff(page).getByRole('button', { name: /getting an ASL interpreter/ }).click();
  const link = await page.getByRole('link', { name: 'Open customer screen' }).getAttribute('href');
  const second = await context.newPage();
  await second.goto(`/${link}`);
  await expect(second.getByText('I am getting an ASL interpreter for you.')).toBeVisible();
  await check(second);
  await page.goto('about:blank'); // Closing the desk clears the second screen.
  await expect(second.getByText('Welcome. You can sign here.')).toBeVisible();
});
