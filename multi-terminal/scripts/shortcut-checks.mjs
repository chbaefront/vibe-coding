import { expect } from '@playwright/test';
import assert from 'node:assert/strict';
import path from 'node:path';

export async function checkMissingPaneShortcut({ page, buffer, pass }) {
  await expect.poll(() => buffer(0)).toContain('PS ');
  await page.evaluate(() => {
    const ctrl = [...window.__terminalTest.controllers.values()][0];
    ctrl.focus();
    window.__missingPaneInput = [];
    window.__missingPaneSubscription = ctrl.terminal.onData((data) =>
      window.__missingPaneInput.push(data),
    );
  });
  try {
    await page.keyboard.press('Alt+4');
    await page.keyboard.press('Alt+1');
    await expect(page.locator('.terminal-pane')).toHaveCount(1);
    assert(
      await page.evaluate(
        () =>
          document.activeElement ===
          [...window.__terminalTest.controllers.values()][0].terminal.textarea,
      ),
    );
    assert.deepEqual(
      await page.evaluate(() =>
        window.__missingPaneInput.filter((data) => data !== '\x1b[I' && data !== '\x1b[O'),
      ),
      [],
    );
    assert(!(await buffer(0)).includes('digit-argument'));
    pass('Alt+4 with no fourth pane is consumed without leaking a digit argument or losing focus');
  } finally {
    await page.evaluate(() => {
      window.__missingPaneSubscription.dispose();
      delete window.__missingPaneSubscription;
      delete window.__missingPaneInput;
    });
  }
}

export async function checkShortcuts({ page, root, buffer, pass }) {
  for (let i = 0; i < 4; i++) await expect.poll(() => buffer(i)).toContain('PS ');
  await page.evaluate(() => {
    window.__shortcutInput = [];
    window.__shortcutSubscriptions = [...window.__terminalTest.controllers.values()].map(
      (ctrl, index) => ctrl.terminal.onData((data) => window.__shortcutInput.push({ index, data })),
    );
    [...window.__terminalTest.controllers.values()][0].focus();
  });
  try {
    await page.keyboard.down('Alt');
    for (const digit of ['2', '1', '4', '3', '1', '2', '4', '1']) {
      await page.keyboard.press(digit);
      await expect
        .poll(() =>
          page.evaluate(
            (index) => {
              const ctrl = [...window.__terminalTest.controllers.values()][index];
              return document.activeElement === ctrl.terminal.textarea;
            },
            Number(digit) - 1,
          ),
        )
        .toBe(true);
    }
    // Include auto-repeat and releasing Alt before the number key.
    await page.keyboard.down('4');
    await page.keyboard.down('4');
    await page.keyboard.down('4');
    await page.keyboard.up('Alt');
    await page.keyboard.up('4');
    await expect(page.locator('.terminal-pane.active')).toHaveCount(1);
    await expect(page.locator('.xterm.focus')).toHaveCount(1);
    // Focus-in/out reports are requested by ConPTY and are legitimate protocol
    // traffic. Only key input must be swallowed by application shortcuts.
    const input = await page.evaluate(() =>
      window.__shortcutInput.filter(({ data }) => data !== '\x1b[I' && data !== '\x1b[O'),
    );
    assert.deepEqual(
      input,
      [],
      `App shortcuts leaked into terminal input: ${JSON.stringify(input)}`,
    );
    await page.evaluate(() => {
      window.__shortcutInput = [];
    });
    await page.keyboard.press('4');
    await page.keyboard.press('Backspace');
    const afterRelease = await page.evaluate(() => window.__shortcutInput);
    assert(
      afterRelease.some(({ index, data }) => index === 3 && data === '4'),
      'normal digits must work again after Alt is released',
    );
    for (let i = 0; i < 4; i++) assert(!(await buffer(i)).includes('digit-argument'));
    pass(
      'Alt+1–4 switches focus without sending bytes to any shell, including held Alt and auto-repeat',
    );

    assert(
      await page.evaluate(() =>
        [...window.__terminalTest.controllers.values()].every(
          (ctrl) => ctrl.terminal.options.cursorInactiveStyle === 'none',
        ),
      ),
    );
    await expect(page.locator('.xterm-cursor-outline')).toHaveCount(0);
    await page.screenshot({ path: path.join(root, 'test-results', 'shortcut-cursor.png') });
    pass('only the focused terminal shows a cursor; inactive outline cursors are hidden');
  } finally {
    await page.keyboard.up('Alt');
    await page.keyboard.up('4');
    await page.evaluate(() => {
      for (const subscription of window.__shortcutSubscriptions) subscription.dispose();
      delete window.__shortcutInput;
      delete window.__shortcutSubscriptions;
    });
  }
}
