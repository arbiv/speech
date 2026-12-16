const { test, expect } = require('@playwright/test');

test.describe('Landing page', () => {
  test('loads with game selector', async ({ page }) => {
    await page.goto('/');
    await expect(page).toHaveTitle('משחקי דיבור');
    await expect(page.locator('h1')).toContainText('משחקי דיבור');
    await expect(page.locator('.game-card').first()).toBeVisible();
    await expect(page.locator('.game-card').first()).toHaveAttribute('href', 'games/verbs-game.html');
    await expect(page.locator('.game-card')).toHaveCount(4);
    await page.screenshot({ path: 'screenshots/index.png', fullPage: true });
  });
});

test.describe('Verbs game', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/games/verbs-game.html');
  });

  test('loads with all verb tabs and both characters', async ({ page }) => {
    await expect(page).toHaveTitle('פעלים - זכר ונקבה');
    await expect(page.locator('.verb-tab')).toHaveCount(8);
    await expect(page.locator('#jonathan-card')).toBeVisible();
    await expect(page.locator('#noa-card')).toBeVisible();
    await page.screenshot({ path: 'screenshots/verbs-game.png', fullPage: true });
  });

  test('first verb tab is active with correct words', async ({ page }) => {
    await expect(page.locator('.verb-tab').first()).toHaveClass(/active/);
    await expect(page.locator('#j-word')).toContainText('קופץ');
    await expect(page.locator('#n-word')).toContainText('קופצת');
  });

  test('clicking a verb tab updates the displayed words', async ({ page }) => {
    await page.locator('.verb-tab').nth(1).click();
    await expect(page.locator('.verb-tab').nth(1)).toHaveClass(/active/);
    await expect(page.locator('#j-word')).toContainText('צוחק');
    await expect(page.locator('#n-word')).toContainText('צוחקת');
    await page.screenshot({ path: 'screenshots/verb-eating.png', fullPage: true });
  });

  test('streak counter starts at zero', async ({ page }) => {
    await expect(page.locator('#streak-num')).toHaveText('0');
  });

  test('click mode is active by default', async ({ page }) => {
    await expect(page.locator('#mode-click')).toHaveClass(/active/);
    await expect(page.locator('#mode-voice')).toBeVisible();
  });
});

test.describe('Forest route game', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/games/forest-route-game.html');
  });

  test('loads with title and subtitle', async ({ page }) => {
    await expect(page).toHaveTitle('היער הקסום לארמון');
    await expect(page.locator('h1')).toContainText('הדרך ביער הקסום לארמון');
    await expect(page.locator('.subtitle')).toBeVisible();
    await page.screenshot({ path: 'screenshots/forest-route-game.png', fullPage: true });
  });

  test('shows 14 tiles on the board', async ({ page }) => {
    await expect(page.locator('.tile')).toHaveCount(14);
  });

  test('first tile is current and rest are locked', async ({ page }) => {
    await expect(page.locator('.tile.current')).toHaveCount(1);
    await expect(page.locator('.tile.locked')).toHaveCount(13);
  });

  test('progress label starts at 0/14', async ({ page }) => {
    await expect(page.locator('#progressLabel')).toContainText('0 / 14');
  });

  test('clicking the current tile advances progress', async ({ page }) => {
    await page.locator('.tile.current').click();
    await expect(page.locator('#progressLabel')).toContainText('1 / 14');
    await expect(page.locator('.tile.done')).toHaveCount(1);
  });

  test('sound toggle button is visible', async ({ page }) => {
    await expect(page.locator('#soundToggle')).toBeVisible();
  });
});

test.describe('Plurals emoji game', () => {
  test('loads with title and starting progress', async ({ page }) => {
    await page.goto('/games/plurals-emoji-game.html');
    await expect(page).toHaveTitle('משחק יחיד ורבים');
    await expect(page.locator('#progress-text')).toContainText('פריט 1 מתוך 10');
    await page.screenshot({ path: 'screenshots/plurals-emoji-game.png', fullPage: true });
  });
});

test.describe('Transport sorting game', () => {
  test('loads with title and starting progress', async ({ page }) => {
    await page.goto('/games/transport-sorting-game.html');
    await expect(page).toHaveTitle('לאן שייך כלי התחבורה?');
    await expect(page.locator('#progress-text')).toContainText('0 / 14');
    await page.screenshot({ path: 'screenshots/transport-sorting-game.png', fullPage: true });
  });
});

test.describe('Pizzeria game', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/games/pizzeria-game.html');
    await page.locator('#nameinp').fill('פיצה בדיקה');
    await page.locator('[data-act="start"]').click();
  });

  test('a baked pizza can be served to the first customer for money', async ({ page }) => {
    await expect(page).toHaveTitle('משחק הפיצרייה');
    await expect(page.locator('#money')).toHaveText('500 ₪');
    const customer = page.locator('.cust[data-act^="serve"]').first();
    await expect(customer).toBeVisible();
    const order = await customer.locator('.ord').innerText();
    for (const step of ['dough', 'sauce', 'cheese']) {
      await page.locator(`[data-act="ing:${step}"]`).click();
    }
    if (order.includes('זיתים')) await page.locator('[data-act="ing:olive"]').click();
    await page.locator('[data-act="ing:bake"]').click();
    await page.locator('.cust.can').click({ timeout: 15_000 });
    await expect(page.locator('#money')).not.toHaveText('500 ₪');
    await page.screenshot({ path: 'screenshots/pizzeria-game.png', fullPage: true });
  });

  test('a saved game can be continued after reload', async ({ page }) => {
    await page.locator('[data-act="order:base"]').click();
    await expect(page.locator('#money')).toHaveText('440 ₪');
    await page.reload();
    await page.locator('[data-act="load"]').click();
    await expect(page.locator('#pname')).toHaveText('פיצה בדיקה');
    await expect(page.locator('#money')).toHaveText('440 ₪');
  });
});
