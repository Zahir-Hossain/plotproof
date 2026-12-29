import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { expect, test, type Page } from '@playwright/test';

const require = createRequire(import.meta.url);
const axeSource = readFileSync(require.resolve('axe-core/axe.min.js'), 'utf8');

async function axe(page: Page) {
  await page.addScriptTag({ content: axeSource });
  return page.evaluate(async () => {
    // @ts-expect-error: injected global
    const r = await window.axe.run(document, { resultTypes: ['violations'] });
    return (r.violations as { id: string; impact: string; nodes: unknown[] }[]).map((v) => ({ id: v.id, impact: v.impact, count: v.nodes.length }));
  });
}

test('landing: the specimen demonstrates itself until the reader takes over', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.goto('/');
  const title = page.locator('.specimen-title');
  await expect(title).toContainText("Gentoo's bar is drawn");
  await expect(title).toContainText('Bars start at zero', { timeout: 9000 }); // nobody touched anything
  await page.getByRole('button', { name: 'Restore the 3,500 g axis' }).click();
  await page.mouse.move(2, 2); // pointer gone, focus gone: still the reader's choice
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await page.waitForTimeout(6000);
  await expect(title).toContainText("Gentoo's bar is drawn");
});

test('landing: the specimen holds still under reduced motion', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/');
  await page.waitForTimeout(6000);
  await expect(page.locator('.specimen-title')).toContainText("Gentoo's bar is drawn");
});

test('landing: the specimen demonstrates the axis decision', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('See what your data is really saying.');
  const gauge = page.locator('.specimen .gauge');
  await expect(gauge).toContainText('7.85×');
  await page.getByRole('button', { name: 'Start the axis at zero' }).click();
  await expect(gauge).not.toContainText('7.85×');
  await expect(page.locator('.specimen-title')).toHaveText('Bars start at zero, so their lengths are proportional to the values.');
  const violations = await axe(page);
  expect(violations.filter((v) => v.impact === 'serious' || v.impact === 'critical')).toEqual([]);
});

test('workspace: finding, alternative, edit, and the finding resolves', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Open the penguin example' }).click();
  const findings = page.locator('aside.findings');
  await expect(findings.getByRole('button', { name: /Discrepancy\s*Bars start at 3,500 g, not zero/ })).toBeVisible();
  await expect(findings).toContainText('Lie factor = (7.85 − 1) / (1.37 − 1) = 18.4');
  await expect(page.locator('#alt-title + p')).toHaveText('Start the axis at zero');

  // Choose a different alternative from the finding.
  await findings.getByRole('button', { name: 'Compare: Keep the range, show dots with 95% intervals' }).click();
  await expect(page.locator('#alt-title + p')).toHaveText('Keep the range, show dots with 95% intervals');
  await expect(page.locator('.ledger')).toContainText('Dots with intervals');

  // Fix the specified chart: clear the axis floor.
  const from = page.getByRole('textbox', { name: 'Axis from' });
  await from.fill('');
  await from.press('Enter');
  await expect(findings.getByRole('button', { name: /Bars start at/ })).toHaveCount(0);
  await expect(findings).toContainText('1 to consider');

  const violations = await axe(page);
  expect(violations.filter((v) => v.impact === 'serious' || v.impact === 'critical')).toEqual([]);
});

test('the drawn bars match the finding: rendered heights give the reported ratios', async ({ page }) => {
  await page.goto('/?example=penguins');
  const heights = async (chart: string) =>
    page.getByRole('group', { name: new RegExp(chart) }).evaluate((svg) =>
      [...svg.querySelectorAll('path[data-emphasis]')].map((p) => (p as SVGPathElement).getBBox().height),
    );
  await expect(page.locator('aside.findings')).toContainText('drawn 7.85 times');
  // The axis animates when a chart changes; poll until the geometry settles.
  const ratio = async (chart: string) => {
    const [a, g] = await heights(chart);
    return g! / a!;
  };
  await expect.poll(() => ratio('Chart as specified')).toBeCloseTo(7.854, 2);
  await expect.poll(() => ratio('Alternative chart')).toBeCloseTo(1.372, 2);
});

test('names and units: renaming flows through; a unit change is never a silent relabel', async ({ page }) => {
  await page.goto('/?example=reaction');
  const findings = page.locator('aside.findings');
  await page.getByRole('button', { name: 'Edit', exact: true }).click();
  const name = page.getByRole('textbox', { name: 'Name for rt_ms' });
  await name.fill('Response time');
  await name.press('Enter');
  await expect(page.locator('#spec-title + p')).toHaveText('Response time by Condition');

  // Changing a stated unit asks whether to relabel or convert, and changes nothing until answered.
  const unit = page.getByRole('textbox', { name: 'Unit of the numbers in the file' });
  await unit.fill('s');
  await unit.press('Enter');
  const confirm = page.getByRole('alertdialog');
  await expect(confirm).toContainText("No number will change: the file's first value, 331 ms, would be read as 331 s.");
  await expect(confirm).toContainText('1,000 times too large');
  await expect(findings).toContainText('Bars start at 350 ms, not zero');

  // Converting changes the numbers and the axis limit together.
  await confirm.getByRole('button', { name: 'Convert the values to s' }).click();
  await expect(findings).toContainText('Bars start at 0.35 s, not zero');
  await expect(findings).toContainText('Lie factor = (2.46 − 1) / (1.21 − 1) = 6.9');
  await expect(page.getByRole('textbox', { name: 'Axis from' })).toHaveValue('0.35');
  await expect(page.locator('.ledger')).toContainText('shown in s, every value × 0.001');
  await expect(findings).toContainText('Values are shown in s, converted from ms in the file');

  // Converting back restores the original numbers.
  await page.getByLabel('Show values in').selectOption('ms');
  await expect(findings).toContainText('Bars start at 350 ms, not zero');
  await expect(page.getByRole('textbox', { name: 'Axis from' })).toHaveValue('350');

  // A relabel is possible, but only explicitly, and the column name then contradicts it.
  await unit.fill('s');
  await unit.press('Enter');
  await page.getByRole('alertdialog').getByRole('button', { name: 'The file is in s: change the label only' }).click();
  await expect(findings).toContainText('Bars start at 350 s, not zero');
  await expect(findings).toContainText('The column name suggests ms, but the file\'s unit is given as s');
});

test('reproducibility: a saved report restores every decision', async ({ page }) => {
  await page.goto('/?example=penguins');
  await page.locator('aside.findings').getByRole('button', { name: 'Compare: Keep the range, show dots with 95% intervals' }).click();
  await page.getByRole('button', { name: 'Export' }).click();
  const [download] = await Promise.all([page.waitForEvent('download'), page.locator('[data-export="report-json"]').click()]);
  const reportPath = (await download.path())!;

  // Change things, then apply the report.
  const from = page.getByRole('textbox', { name: 'Axis from' });
  await from.fill('');
  await from.press('Enter');
  await expect(page.getByRole('textbox', { name: 'Axis from' })).toHaveValue('');
  await page.locator('input[accept=".json,application/json"]').setInputFiles({ name: 'penguins-audit.json', mimeType: 'application/json', buffer: readFileSync(reportPath) });
  await expect(page.locator('.notices')).toContainText('Applied the decisions from "penguins-audit.json"');
  await expect(page.getByRole('textbox', { name: 'Axis from' })).toHaveValue('3500');
  await expect(page.locator('#alt-title + p')).toHaveText('Keep the range, show dots with 95% intervals');

  // Something that is not a report is refused with a reason.
  await page.locator('input[accept=".json,application/json"]').setInputFiles({ name: 'other.json', mimeType: 'application/json', buffer: Buffer.from('{"hello":1}') });
  await expect(page.locator('.notices')).toContainText('not a PlotProof audit report');
});

/**
 * The report has to describe the chart that was actually drawn, including when
 * the two charts are of different columns. Only the page exercises the wiring:
 * the specified and alternative variables going into the report, and the
 * alternative's own variable coming back out of a restore.
 */
test('reproducibility: the report describes both charts, and both come back', async ({ page }) => {
  await page.goto('/?example=penguins');
  await expect(page.locator('aside.findings')).toBeVisible();
  const grab = async (id: string) => {
    await page.getByRole('button', { name: 'Export' }).click();
    const [download] = await Promise.all([page.waitForEvent('download'), page.locator(`[data-export="${id}"]`).click()]);
    return readFileSync((await download.path())!, 'utf8');
  };

  // An axis limit the chart cannot honour: the report must not present it as used.
  const from = page.getByRole('textbox', { name: 'Axis from' });
  await from.fill('9000');
  await from.press('Enter');
  await expect(page.locator('.ledger')).toContainText('The axis maximum must be greater than the minimum');
  const truncated = JSON.parse(await grab('report-json'));
  expect(truncated.specified.spec.yMin).toBe(9000);
  expect(truncated.specified.axis.domain[1]).toBe(6000);
  expect(truncated.specified.specIssues).toEqual(['The axis maximum must be greater than the minimum; the automatic range is used instead.']);
  expect(await grab('report-md')).toContain(
    'Not applied to the chart as specified: The axis maximum must be greater than the minimum; the automatic range is used instead.',
  );

  // Put the alternative on another column, in another unit.
  await from.fill('');
  await from.press('Enter');
  const editing = page.locator('.decisions-target fieldset.segmented');
  await editing.getByRole('radio', { name: 'Alternative' }).check({ force: true });
  await page.getByLabel('Y', { exact: true }).selectOption('flipper_length_mm');
  await editing.getByRole('radio', { name: 'As specified' }).check({ force: true });

  const report = JSON.parse(await grab('report-json'));
  expect(report.units.file).toBe('g');
  expect(report.alternative.units.file).toBe('mm');
  expect(report.alternative.variable.label).toBe('Flipper length');
  expect(await grab('report-md')).toContain('It plots Flipper length (mm) by Species, not Body mass (g) by Species.');

  // Restoring it brings the alternative's own label and unit back with it. The
  // label in the report is deliberately not the one this file would supply, so
  // that the assertion can only pass if the restore applied the report's.
  report.alternative.variable.label = 'Flipper span';
  await page.getByLabel('Y', { exact: true }).selectOption('bill_depth_mm');
  await page.locator('input[accept=".json,application/json"]').setInputFiles({
    name: 'two-column-audit.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(report)),
  });
  await expect(page.locator('.notices')).toContainText('Applied the decisions from "two-column-audit.json", written by PlotProof');
  await expect(page.getByRole('group', { name: /Alternative chart/ })).toHaveAttribute('aria-label', /Flipper span by Species/);

  // A report from before the alternative's variable was recorded says so.
  const old = JSON.parse(JSON.stringify(report));
  delete old.alternative.variable;
  await page.locator('input[accept=".json,application/json"]').setInputFiles({
    name: 'old-audit.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(old)),
  });
  await expect(page.locator('.notices')).toContainText(
    'the report does not record that column\'s label, unit or measurement scale',
  );
});

test('workspace: keyboard reading of chart values', async ({ page }) => {
  await page.goto('/?example=penguins');
  const chart = page.getByRole('group', { name: /Chart as specified/ });
  await chart.focus();
  await page.keyboard.press('ArrowRight');
  await expect(page.locator('.chart-live').first()).toContainText('Adelie');
  await page.keyboard.press('ArrowRight');
  await expect(page.locator('.chart-live').first()).toContainText('Gentoo');
});

test('exports: PNG, SVG and both report formats', async ({ page }) => {
  await page.goto('/?example=penguins');
  await expect(page.locator('aside.findings')).toBeVisible();
  const run = async (id: string) => {
    await page.getByRole('button', { name: 'Export' }).click();
    const [download] = await Promise.all([page.waitForEvent('download'), page.locator(`[data-export="${id}"]`).click()]);
    return { name: download.suggestedFilename(), body: readFileSync((await download.path())!) };
  };

  const png = await run('png-comparison');
  expect(png.name).toBe('penguins-comparison.png');
  expect(png.body.subarray(1, 4).toString()).toBe('PNG');
  expect(png.body.length).toBeGreaterThan(20_000);

  const svg = await run('svg-specified');
  const svgText = svg.body.toString('utf8');
  expect(svgText).toContain('<svg');
  expect(svgText).toContain('@font-face');
  expect(svgText).toContain('Body mass (g), mean');

  const md = await run('report-md');
  const mdText = md.body.toString('utf8');
  expect(mdText).toContain('# PlotProof audit: penguins.csv');
  expect(mdText).toMatch(/SHA-256: `[0-9a-f]{64}`/);
  expect(mdText).toContain('Lie factor');

  const json = JSON.parse((await run('report-json')).body.toString('utf8'));
  expect(json.schema).toBe('plotproof-audit/1');
  expect(json.findings[0].id).toBe('bar-proportion');
  expect(json.differences).toEqual([{ decision: 'Axis from', specified: '3500', alternative: 'Automatic' }]);
});

test('upload: a valid file loads and its problems are reported; an invalid file is refused', async ({ page }) => {
  await page.goto('/');
  const csv = ['site,level', 'A,12', 'A,14', 'A,<5', 'B,20', 'B,22', 'B,21', 'C,9', 'C,NA', 'C,11'].join('\n');
  await page.locator('input[type=file]').setInputFiles({ name: 'samples.csv', mimeType: 'text/csv', buffer: Buffer.from(csv) });
  const findings = page.locator('aside.findings');
  await expect(findings).toContainText('1 level entry is not a number and is left out');
  await expect(page.locator('.dataset-name')).toContainText('samples.csv');
  await expect(page.locator('.tag-uploaded')).toHaveText('Your file');

  await page.getByRole('button', { name: 'Change data' }).click();
  await page.locator('input[type=file]').setInputFiles({ name: 'notes.csv', mimeType: 'text/csv', buffer: Buffer.from('a,b\nx,y\nz,w\n') });
  await expect(page.getByRole('alert')).toContainText('No column contains numbers');
});

test('dark theme: chosen palette on screen, light palette in exports, and accessible', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.goto('/?example=penguins');
  const bar = page.getByRole('group', { name: /Chart as specified/ }).locator('path[data-emphasis]').first();
  await expect(bar).toHaveAttribute('fill', '#5F93CF');
  const violations = await axe(page);
  expect(violations.filter((v) => v.impact === 'serious' || v.impact === 'critical')).toEqual([]);

  await page.getByRole('button', { name: 'Export' }).click();
  const [download] = await Promise.all([page.waitForEvent('download'), page.locator('[data-export="svg-specified"]').click()]);
  const svg = readFileSync((await download.path())!, 'utf8');
  expect(svg).toContain('fill="#2C5F99"');
  expect(svg).not.toContain('#5F93CF');

  // An explicit choice overrides the system setting.
  await page.getByLabel('Theme').selectOption('light');
  await expect(bar).toHaveAttribute('fill', '#2C5F99');
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
});

test('print: light colours, every finding expanded, no controls', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.goto('/?example=penguins');
  await page.emulateMedia({ media: 'print', colorScheme: 'dark' });
  await page.evaluate(() => window.dispatchEvent(new Event('beforeprint')));
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  await expect(page.locator('.finding-body')).toHaveCount(3);
  await expect(page.locator('.decisions')).toBeHidden();
  await expect(page.locator('.quiet-list').first()).toBeVisible();
  await page.evaluate(() => window.dispatchEvent(new Event('afterprint')));
  await expect(page.locator('.finding-body')).toHaveCount(1);
});

test('mobile: no horizontal overflow, and the decisions fold away', async ({ browser }) => {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  for (const url of ['/', '/?example=clinic']) {
    await page.goto(url);
    await page.waitForTimeout(300);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(overflow, url).toBeLessThanOrEqual(0);
  }
  const toggle = page.getByRole('button', { name: /Chart decisions/ });
  await expect(toggle).toHaveAttribute('aria-expanded', 'false');
  await expect(page.getByRole('textbox', { name: 'Axis from' })).toBeHidden();
  await toggle.click();
  await expect(page.getByRole('textbox', { name: 'Axis from' })).toBeVisible();
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow).toBeLessThanOrEqual(0);
  await page.close();
});
