import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { existsSync } from 'node:fs';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { preview } from 'vite';

const chromePath = process.env.CHROME_BIN ?? [
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser',
  join(process.env.PROGRAMFILES ?? 'C:/Program Files', 'Google/Chrome/Application/chrome.exe'),
].find(existsSync);
assert.ok(chromePath, 'Set CHROME_BIN to a local Chrome or Chromium executable.');

function connect(chrome) {
  let id = 0;
  let buffer = '';
  let disconnected;
  const requests = new Map();
  const events = [];
  const disconnect = (error) => {
    disconnected = error;
    for (const { reject } of requests.values()) reject(error);
  };
  chrome.on('error', disconnect);
  chrome.once('exit', (code, signal) => disconnect(new Error(`Chromium exited (${code ?? signal}).`)));
  chrome.stdio[4].setEncoding('utf8');
  chrome.stdio[4].on('data', (chunk) => {
    buffer += chunk;
    for (let end = buffer.indexOf('\0'); end >= 0; end = buffer.indexOf('\0')) {
      const message = JSON.parse(buffer.slice(0, end));
      buffer = buffer.slice(end + 1);
      const request = requests.get(message.id);
      if (request) {
        if (message.error) request.reject(new Error(message.error.message));
        else request.resolve(message.result);
      } else if (['Runtime.exceptionThrown', 'Page.fileChooserOpened', 'Network.requestWillBeSent'].includes(message.method)) {
        events.push(message);
      }
    }
  });
  const send = (method, params = {}, sessionId) => {
    if (disconnected) return Promise.reject(disconnected);
    const requestId = ++id;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(`CDP timed out on ${method}.`)), 8000);
      requests.set(requestId, {
        resolve: (value) => { clearTimeout(timer); resolve(value); },
        reject: (error) => { clearTimeout(timer); reject(error); },
      });
      chrome.stdio[3].write(`${JSON.stringify({ id: requestId, method, params, sessionId })}\0`, (error) => {
        if (error) requests.get(requestId)?.reject(error);
      });
    }).finally(() => requests.delete(requestId));
  };
  return { send, events };
}

async function until(read, description) {
  for (let i = 0; i < 150; i++) {
    const value = await read();
    if (value) return value;
    await delay(50);
  }
  throw new Error(`Timed out waiting for ${description}.`);
}

const temp = await mkdtemp(join(tmpdir(), 'couple-phase3-'));
let vite;
let chrome;
let closeBrowser;
try {
  const her = 'Nora'.repeat(18);
  const him = 'Ishan'.repeat(14);
  const whatsapp = join(temp, `${'WhatsApp chat export '.repeat(7).trim()}.txt`);
  const invalid = join(temp, 'invalid.txt');
  const telegram = join(temp, 'result.json');
  await Promise.all([
    writeFile(whatsapp, [
      `2024-04-03, 12:01 - ${her}: Signal signal in the garden.`,
      `2024-04-04, 13:02 - ${him}: Near the footpath.`,
      `2025-04-05, 14:03 - ${her}: Tea by the window.`,
    ].join('\n')),
    writeFile(invalid, 'Invalid export content'),
    writeFile(telegram, JSON.stringify({ name: 'Synthetic Telegram', type: 'personal_chat', messages: [
      { id: 1, type: 'message', from: her, from_id: 'user1', date: '2024-05-01T04:00:00Z', text: 'Signal from Telegram.' },
      { id: 2, type: 'message', from: him, from_id: 'user2', date: '2024-05-01T04:02:00Z', text: 'A reply from Telegram.' },
    ] })),
  ]);
  vite = await preview({
    build: { outDir: process.env.ANALYZER_BUILD_DIR ?? 'dist' },
    preview: { host: '127.0.0.1', port: 0, strictPort: true },
  });
  chrome = spawn(chromePath, [
    '--headless=new', '--remote-debugging-pipe', '--no-first-run', '--no-default-browser-check',
    '--disable-background-networking', '--mute-audio',
    `--user-data-dir=${join(temp, 'profile')}`,
  ], { stdio: ['ignore', 'ignore', 'ignore', 'pipe', 'pipe'] });
  const { send, events } = connect(chrome);
  closeBrowser = () => send('Browser.close');
  const { targetId } = await send('Target.createTarget', { url: 'about:blank' });
  const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true });
  const cdp = (method, params) => send(method, params, sessionId);
  const evaluate = async (expression) => {
    const { result, exceptionDetails } = await cdp('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
    if (exceptionDetails) throw new Error(exceptionDetails.exception?.description ?? exceptionDetails.text);
    return result.value;
  };
  const waitFor = async (expression, description) => {
    try {
      return await until(() => evaluate(expression), description);
    } catch (error) {
      const page = await evaluate(`({ active: document.activeElement?.outerHTML.slice(0, 220),
        alerts: Array.from(document.querySelectorAll('[role=alert]')).map(alert => alert.textContent),
        openDialogs: Array.from(document.querySelectorAll('dialog[open]')).map(dialog => dialog.getAttribute('aria-labelledby')),
        currentChapter: document.querySelector('nav [aria-current]')?.dataset.navId,
        scrollY })`).catch(() => null);
      const runtimeErrors = events.filter(({ method }) => method === 'Runtime.exceptionThrown');
      throw new Error(`${error.message} ${JSON.stringify(page)} ${runtimeErrors.map(({ params }) => params.exceptionDetails.exception?.description ?? params.exceptionDetails.text).join('\n')}`, { cause: error });
    }
  };
  const find = (selector) => `document.querySelector(${JSON.stringify(selector)})`;
  const click = async (selector) => {
    await waitFor(`!!${find(selector)}`, selector);
    await evaluate(`${find(selector)}.click()`);
  };
  const pressButton = async (label, selector = 'button') => {
    const button = `Array.from(document.querySelectorAll(${JSON.stringify(selector)})).find(button => !button.disabled && button.textContent.trim().includes(${JSON.stringify(label)}))`;
    await waitFor(`!!(${button})`, label);
    await evaluate(`(${button}).focus()`);
    await key('Enter');
  };
  const size = async (width, height) => {
    const mobile = width < 768;
    await cdp('Emulation.setDeviceMetricsOverride', {
      width, height, deviceScaleFactor: 1, mobile,
      screenOrientation: { type: width > height ? 'landscapePrimary' : 'portraitPrimary', angle: width > height ? 90 : 0 },
    });
    await cdp('Emulation.setTouchEmulationEnabled', { enabled: mobile });
    await waitFor(`innerWidth === ${width} || document.documentElement.clientWidth === ${width}`, `${width}px viewport`);
  };
  const key = async (key, shift = false) => {
    const codes = { Tab: 9, Enter: 13, Escape: 27, ArrowRight: 39, ArrowDown: 40, End: 35 };
    for (const type of ['keyDown', 'keyUp']) {
      const text = type === 'keyDown' && key === 'Enter' ? '\r' : undefined;
      await cdp('Input.dispatchKeyEvent', { type, key, code: key, text, windowsVirtualKeyCode: codes[key], modifiers: shift ? 8 : 0 });
    }
  };
  const pickFile = async (trigger, file) => {
    const priorCount = events.length;
    await trigger();
    const { params } = await until(() => events.slice(priorCount).find(({ method }) => method === 'Page.fileChooserOpened'), 'native file chooser request');
    await cdp('DOM.setFileInputFiles', { backendNodeId: params.backendNodeId, files: [file] });
  };
  const checkFocusCycle = async () => {
    const modalFocused = 'Boolean(document.activeElement.closest("dialog[open]"))';
    await waitFor(modalFocused, 'focus inside the dialog');
    for (const shift of [true, false, false, false]) {
      await key('Tab', shift);
      assert.equal(await evaluate(modalFocused), true, 'Tab must stay within the dialog');
    }
    await evaluate('document.querySelector("main").focus()');
    assert.equal(await evaluate(modalFocused), true, 'background must be inert while a dialog is open');
  };
  const waitSection = async (id) => {
    const coordinates = `(() => { const section = document.getElementById(${JSON.stringify(id)}); const root = document.documentElement;
      const expectedTop = parseFloat(getComputedStyle(root).scrollPaddingTop) + parseFloat(getComputedStyle(section).scrollMarginTop);
      return { top: section.getBoundingClientRect().top, expectedTop }; })()`;
    try {
      await waitFor(`(() => { const { top, expectedTop } = ${coordinates}; return Math.abs(top - expectedTop) < 13; })()`, `${id} scroll position`);
    } catch (error) {
      const detail = `${error.message} ${JSON.stringify(await evaluate(coordinates))}`;
      throw new Error(detail, { cause: error });
    }
  };
  const clickOnScreen = async (selector) => {
    const point = await evaluate(`(() => {
      const button = ${find(selector)};
      button.scrollIntoView({ inline: 'center', block: 'nearest', behavior: 'instant' });
      const { x, y, width, height } = button.getBoundingClientRect();
      return { x: x + width / 2, y: y + height / 2 };
    })()`);
    await cdp('Input.dispatchMouseEvent', { type: 'mousePressed', ...point, button: 'left', buttons: 1, clickCount: 1 });
    await cdp('Input.dispatchMouseEvent', { type: 'mouseReleased', ...point, button: 'left', buttons: 0, clickCount: 1 });
  };
  const checkNoOverflow = async () => {
    const overflow = await evaluate(`(() => {
      const { scrollWidth, clientWidth } = document.documentElement;
      if (scrollWidth <= clientWidth + 1) return null;
      return { scrollWidth, clientWidth, elements: Array.from(document.querySelectorAll('body *')).filter(element =>
        element.getBoundingClientRect().right > clientWidth + 1 && !element.closest('svg')).slice(0, 12).map(element =>
        [element.tagName, element.id, element.getAttribute('class'), Math.round(element.getBoundingClientRect().right)]) };
    })()`);
    assert.ok(!overflow, `page overflows horizontally: ${JSON.stringify(overflow)}`);
  };
  const motion = (value) => cdp('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value }] });
  const controlContrast = (selector, pseudo = null, property = 'color') => evaluate(`(() => {
    const node = ${find(selector)};
    const canvas = document.createElement('canvas');
    const context = canvas.getContext('2d', { willReadFrequently: true });
    const paint = color => { context.fillStyle = color; context.fillRect(0, 0, 1, 1); };
    const luminance = () => {
      const [r, g, b] = Array.from(context.getImageData(0, 0, 1, 1).data.slice(0, 3), value => {
        const channel = value / 255;
        return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
      });
      return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    };
    paint(getComputedStyle(document.documentElement).getPropertyValue('--color-navy').trim());
    paint(getComputedStyle(node).backgroundColor);
    const background = luminance();
    paint(getComputedStyle(node, ${JSON.stringify(pseudo)}).getPropertyValue(${JSON.stringify(property)}));
    const foreground = luminance();
    return (Math.max(background, foreground) + 0.05) / (Math.min(background, foreground) + 0.05);
  })()`);

  await cdp('Runtime.enable');
  await cdp('Page.enable');
  await cdp('Network.enable');
  await cdp('Network.setBlockedURLs', { urls: ['*://fonts.googleapis.com/*', '*://fonts.gstatic.com/*'] });
  await cdp('Page.setInterceptFileChooserDialog', { enabled: true });
  await cdp('Emulation.setTimezoneOverride', { timezoneId: 'UTC' });
  const origin = `http://127.0.0.1:${vite.httpServer.address().port}`;
  await cdp('Page.navigate', { url: `${origin}/` });
  await waitFor('!!document.querySelector("input[type=file]")', 'landing uploader');
  await size(360, 800);
  assert.equal(await evaluate('document.querySelectorAll("main").length'), 1, 'landing main landmark');
  await key('Tab');
  assert.equal(await evaluate('document.activeElement.textContent.trim()'), 'Skip to main content');
  await key('Enter');
  await waitFor('document.activeElement.id === "main-content"', 'skip-link target focus');
  await checkNoOverflow();
  const trustQuestion = 'Array.from(document.querySelectorAll("button[aria-controls]")).find(button => button.textContent.includes("Can I trust this?"))';
  const trustLink = `document.getElementById((${trustQuestion}).getAttribute("aria-controls")).querySelector("a")`;
  await evaluate(`(${trustLink}).focus()`);
  assert.equal(await evaluate(`document.activeElement === (${trustLink})`), false, 'collapsed FAQ link must not take focus');
  await evaluate(`(${trustQuestion}).focus()`);
  await key('Enter');
  await waitFor(`(${trustQuestion}).getAttribute('aria-expanded') === 'true' && (${trustLink}).getBoundingClientRect().height > 0`, 'expanded FAQ answer');
  await waitFor(`!(${trustLink}).closest('[inert]')`, 'FAQ answer accepts focus');
  await key('Tab');
  assert.equal(await evaluate('document.activeElement.href'), await evaluate(`(${trustLink}).href`), 'opened FAQ link must be reachable by keyboard');
  await evaluate(`(${trustQuestion}).click()`);

  const cafeTrigger = '[aria-label="Secret access"]';
  const cafeDialog = '[role="dialog"][aria-label="Access the 3D world"]';
  const firstDigit = '[aria-label="PIN digit 1"]';
  await evaluate(`${find(cafeTrigger)}.focus()`);
  await key('Enter');
  await waitFor(`document.activeElement === ${find(firstDigit)}`, 'keyboard entry into the café PIN prompt');
  await cdp('Input.insertText', { text: '0' });
  assert.equal(await evaluate('document.activeElement.getAttribute("aria-label")'), 'PIN digit 2');
  await key('Escape');
  await waitFor(`!${find(cafeDialog)} && document.activeElement === ${find(cafeTrigger)}`, 'Escape closes the café prompt and restores its trigger');
  await key('Enter');
  await waitFor(`document.activeElement === ${find(firstDigit)} && document.activeElement.value === ''`, 'a fresh café prompt starts with empty digits');
  await pressButton('', `${cafeDialog} button[aria-label="Close"]`);
  await waitFor(`!${find(cafeDialog)} && document.activeElement === ${find(cafeTrigger)}`, 'the close button restores café trigger focus');

  await pickFile(() => pressButton('CHOOSE CHAT EXPORT FILE(S)'), invalid);
  await waitFor('!!document.querySelector("[role=alert]")?.textContent.trim()', 'announced upload error');
  await evaluate(`window.uploadMessages = []; new MutationObserver(() => {
    const message = Array.from(document.querySelectorAll('[role=status]')).find(element => element.textContent.includes('Reading chat files'));
    if (message) window.uploadMessages.push(message.textContent);
  }).observe(document.body, {childList:true, subtree:true, characterData:true})`);
  await pickFile(() => pressButton('CHOOSE CHAT EXPORT FILE(S)'), whatsapp);
  await waitFor('document.activeElement.getAttribute("aria-label") === "Confirm chat import"', 'import preview focus');
  assert.equal(await evaluate('window.uploadMessages.length > 0'), true, 'upload should announce that it started');
  assert.equal(await evaluate(`document.querySelector('main').textContent.includes(${JSON.stringify(whatsapp.split(/[\\/]/).at(-1))})`), true, 'long export filename is displayed');
  await checkNoOverflow();
  await pressButton('Confirm & Explore');
  await waitFor(`!!${find('nav[aria-label="Quick jump navigation"]')} && !!${find('#search')}`, 'staged results');
  assert.equal(await evaluate('document.querySelectorAll("main").length'), 1, 'results main landmark');
  assert.equal(await evaluate('document.activeElement.id'), 'main-content', 'focus should move to the story');

  const searchInput = '#keyword-query';
  await evaluate(`${find(searchInput)}.focus()`);
  await cdp('Input.insertText', { text: 'a very long phrase and variations, '.repeat(8) + 'last' });
  for (const width of [360, 390, 768, 1280]) {
    await size(width, 800);
    await checkNoOverflow();
    assert.equal(await evaluate(`(() => { const input = ${find(searchInput)}; const box = input.getBoundingClientRect();
      return box.left >= 0 && box.right <= document.documentElement.clientWidth && input.value.endsWith('last') && input.scrollLeft > 0; })()`), true, `long query at ${width}px`);
  }
  await evaluate(`(() => { const input = ${find(searchInput)}; input.focus(); input.select(); })()`);
  await cdp('Input.insertText', { text: 'signal' });
  await waitFor(`${find('#search [role=status]')}.textContent.includes('2 occurrences in 1 message')`, 'keyword status with both counts');
  assert.ok(await controlContrast(searchInput, '::placeholder') >= 4.5, 'the keyword placeholder clears 4.5:1 on the navy theme');
  assert.ok(await controlContrast(searchInput, null, 'outline-color') >= 3, 'the keyword focus indicator clears 3:1 on the navy theme');
  console.log('Landing keyboard and file selection, upload feedback, and keyword widths passed.');

  await size(390, 844);
  const gridTrigger = '[aria-label="Open sections grid"]';
  const settingsTrigger = '[aria-label="Chat Settings & Nickname Mapping"]';
  await cdp('Emulation.setSafeAreaInsetsOverride', { insets: { top: 47, left: 8, right: 8, bottom: 34 } });
  await waitFor('document.querySelector("nav").getBoundingClientRect().bottom <= innerHeight - 34', 'bottom rail clears the safe area');
  await click(gridTrigger);
  await checkFocusCycle();
  await key('Escape');
  await waitFor(`document.activeElement === ${find(gridTrigger)} && !document.querySelector('dialog[open]')`, 'grid focus restoration');
  await click(gridTrigger);
  await waitFor('!!document.querySelector("dialog[open]")', 'grid before rotation');
  await size(844, 390);
  await cdp('Emulation.setSafeAreaInsetsOverride', { insets: { top: 0, left: 44, right: 44, bottom: 21 } });
  await waitFor('!document.querySelector("dialog[open]")', 'grid closes at landscape desktop breakpoint');
  await waitFor('Boolean(document.activeElement.dataset.navId)', 'rotation restores focus to a visible chapter');
  await waitFor(`(() => { const rect = document.querySelector('nav').getBoundingClientRect();
    return rect.left >= 43 && rect.right <= innerWidth - 43; })()`, 'landscape rail clears the side safe areas');
  await checkNoOverflow();
  await click(settingsTrigger);
  await checkFocusCycle();
  await key('Escape');
  await waitFor(`document.activeElement === ${find(settingsTrigger)} && !document.querySelector('dialog[open]')`, 'Settings focus restoration');

  await size(1280, 800);
  await cdp('Emulation.setSafeAreaInsetsOverride', { insets: {} });
  await evaluate('window.scrollTo({ top: 0, behavior: "instant" })');
  await waitFor('!!document.querySelector("[data-nav-id=unified][aria-current=page]")', 'initial navigation highlight');
  await clickOnScreen('[data-nav-id=milestones]');
  await waitSection('milestones');
  await waitFor('!!document.querySelector("[data-nav-id=milestones][aria-current=page]")', 'quick-nav click highlight');
  await waitFor(`(() => {
    const item = ${find('[data-nav-id=milestones]')};
    const pill = item.parentElement.firstElementChild.getBoundingClientRect();
    const box = item.getBoundingClientRect();
    return Math.abs((pill.left + pill.width / 2) - (box.left + box.width / 2)) < 1;
  })()`, 'the pill settles over Milestones');
  const points = await evaluate(`(() => {
    const start = document.querySelector('[data-nav-id=milestones]');
    const from = start.getBoundingClientRect();
    const to = document.querySelector('[data-nav-id=calendar]').getBoundingClientRect();
    return { x1: from.left + from.width / 2, x2: to.left + to.width / 2, y: from.top + from.height / 2 };
  })()`);
  const mouse = (type, x, buttons) => cdp('Input.dispatchMouseEvent', {
    type, x, y: points.y, button: type === 'mouseMoved' ? 'none' : 'left', buttons, clickCount: 1,
  });
  await mouse('mousePressed', points.x1, 1);
  for (let step = 1; step <= 6; step++) {
    await delay(35);
    await mouse('mouseMoved', points.x1 + (points.x2 - points.x1) * step / 6, 1);
  }
  await delay(170);
  await mouse('mouseReleased', points.x2, 0);
  await waitFor('!!document.querySelector("[data-nav-id=calendar][aria-current=page]")', 'quick-nav drag and snap highlight');
  await waitSection('calendar');
  await evaluate(`${find('[data-nav-id=calendar]')}.focus({ preventScroll: true })`);
  await key('ArrowRight');
  const nextChapter = await evaluate('document.activeElement.dataset.navId');
  assert.equal(nextChapter, 'activity', 'arrow navigation skips chapters without data');
  await waitSection(nextChapter);
  await waitFor(`Boolean(${find(`[data-nav-id=${nextChapter}][aria-current=page]`)})`, 'keyboard jump highlights the focused chapter');
  console.log('Section grid and Settings focus, rotation, and QuickNav click, drag and keyboard jumps passed.');

  await size(360, 800);
  await click('[aria-label="Next calendar date"]');
  await waitFor(`document.querySelector('#calendar-date').value === '2024-04-04' && ${find('#calendar [role=status]')}.textContent.includes('1 message')`, 'exact count for April 4');
  await evaluate(`${find('#calendar-date')}.focus()`);
  for (let part = 0; part < 6 && await evaluate('document.activeElement.id === "calendar-date"'); part++) await key('Tab');
  assert.equal(await evaluate('document.activeElement.getAttribute("aria-label")'), 'Next calendar date');
  await key('Enter');
  await waitFor(`document.querySelector('#calendar-date').value === '2024-04-05' && ${find('#calendar [role=status]')}.textContent.includes('0 messages')`, 'calendar date changed by keyboard and reports zero');
  await evaluate(`(() => {
    const date = ${find('#calendar-date')};
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(date, '2025-04-05');
    date.dispatchEvent(new Event('input', { bubbles: true }));
  })()`);
  await waitFor(`(() => { const grid = ${find('#calendar [role=img]')};
    const cell = grid.querySelector('[data-selected=true]')?.getBoundingClientRect();
    return grid.scrollLeft > 0 && cell && cell.right <= grid.getBoundingClientRect().right
      && ${find('#calendar [role=status]')}.textContent.includes('1 message'); })()`, 'the distant calendar date is counted and its virtualized week scrolls into view');
  await pressButton('24 Hours', '#activity button');
  await waitFor('document.querySelector("#activity-time").options.length === 24', 'hourly activity options at 360px');
  await evaluate(`${find('#activity-time')}.focus()`);
  const previousHour = await evaluate(`${find('#activity-time')}.value`);
  await key('ArrowDown');
  await waitFor(`${find('#activity-time')}.value !== ${JSON.stringify(previousHour)} && ${find('#activity [role=status]')}.textContent.includes('0 messages')`, 'keyboard selection announces the exact hourly count');
  await key('End');
  await waitFor(`${find('#activity-time')}.value === '23' && ${find('#activity [role=img]')}.scrollLeft > 0`, 'hourly grid scrolls to the keyboard selection');
  assert.equal(await evaluate(`Boolean(${find('#activity [data-selected=true]')})`), true, 'the selected hour is marked in the grid');
  assert.ok(await controlContrast('#calendar-date') >= 4.5, 'calendar control text contrast');
  assert.ok(await controlContrast('#activity-time') >= 4.5, 'activity control text contrast');
  await checkNoOverflow();
  console.log('Keyboard chart inspection and exact values at 360px passed.');

  const linkTrigger = 'Array.from(document.querySelectorAll("button")).find(button => button.textContent.includes("Link Another Platform"))';
  await pickFile(() => pressButton('Link Another Platform'), telegram);
  await waitFor('document.querySelector("dialog[open]")?.textContent.includes("Synthetic Telegram")', 'linked Telegram preview');
  await checkFocusCycle();
  await key('Escape');
  await waitFor(`document.activeElement === (${linkTrigger}) && !document.querySelector('dialog[open]')`, 'linked import cancellation and focus restoration');
  await click(settingsTrigger);
  await pickFile(() => pressButton('+ Add Another', 'dialog[open] button'), telegram);
  await waitFor('document.querySelectorAll("dialog[open]").length === 2', 'linked import layered over Settings');
  await key('Escape');
  await waitFor('document.querySelectorAll("dialog[open]").length === 1 && document.activeElement.textContent.includes("+ Add Another")', 'Escape closes only the linked import and returns to Settings');
  await key('Escape');
  await waitFor('!document.querySelector("dialog[open]")', 'Settings closes after linked import cancellation');
  await pickFile(() => pressButton('Link Another Platform'), telegram);
  await pressButton('Link & Merge Platform', 'dialog[open] button');
  await waitFor(`${find('#search [role=status]')}.textContent.includes('3 occurrences in 2 messages')`, 'current keyword refresh after linking');
  await waitFor(`!document.querySelector('dialog[open]') && document.activeElement === (${linkTrigger})`, 'successful linked import closes and restores focus');

  await motion('reduce');
  await waitFor('document.querySelector("main > section img") && !document.querySelector("main > section video")', 'static story poster');
  await waitFor('!document.documentElement.classList.contains("reveal-ready") && !document.querySelector(".ambient").style.getPropertyValue("--scroll")', 'reduced motion disables scroll parallax and reveals');
  assert.equal(await evaluate('getComputedStyle(document.querySelector("main h1 .hero-anim-item")).opacity'), '1', 'story title remains legible');
  await motion('no-preference');
  await evaluate('window.scrollTo({ top: 0, behavior: "instant" })');
  await waitFor('Boolean(document.querySelector("main > section video") && !document.querySelector("main > section video").paused)', 'autoplay resumes in view');
  await evaluate('window.scrollTo({ top: 2000, behavior: "instant" })');
  await waitFor('document.querySelector("main > section video").paused && Number(document.querySelector(".ambient").style.getPropertyValue("--scroll")) > 0', 'offscreen video pauses and ambient tracks scroll');
  await evaluate(`window.previousAmbient = document.querySelector('.ambient');
    Object.defineProperty(document, 'hidden', { configurable: true, value: true });
    document.dispatchEvent(new Event('visibilitychange'));`);
  await waitFor('document.documentElement.classList.contains("motion-page-hidden") && getComputedStyle(document.querySelector(".ambient__orb")).animationPlayState === "paused"', 'hidden-page handler pauses motion');
  await evaluate('delete document.hidden; document.dispatchEvent(new Event("visibilitychange"));');
  await waitFor('!document.documentElement.classList.contains("motion-page-hidden")', 'visibility resume');

  await clickOnScreen(settingsTrigger);
  await waitFor('Boolean(document.querySelector("dialog[open]"))', 'Settings opens before switching chats');
  await pressButton('Switch / Upload Another Chat', 'dialog[open] button');
  await pressButton('Yes', '[aria-label="Confirm switch chat"] button');
  await waitFor('document.activeElement.id === "main-content" && !document.querySelector("#search")', 'switch to focused landing page');
  await pickFile(() => pressButton('CHOOSE CHAT EXPORT FILE(S)'), whatsapp);
  await pressButton('Confirm & Explore');
  await waitFor('!!document.querySelector("#search")', 'second story after switching');
  await evaluate('window.scrollTo({ top: 2000, behavior: "instant" })');
  await waitFor('document.querySelector(".ambient") !== window.previousAmbient && Number(document.querySelector(".ambient").style.getPropertyValue("--scroll")) > 0', 'new ambient canvas tracks scroll after repeat import');
  assert.ok(await evaluate('performance.getEntriesByType("resource").some(({ name }) => /analyzerWorker-/.test(name))'), 'normal imports load the analyzer worker');

  const requestsBeforeReload = events.length;
  await cdp('Page.addScriptToEvaluateOnNewDocument', { source: 'window.Worker = undefined;' });
  await cdp('Page.reload');
  await waitFor(`!!${find(cafeTrigger)} && !${find('#search')}`, 'reload discards the active story');
  await pickFile(() => pressButton('CHOOSE CHAT EXPORT FILE(S)'), whatsapp);
  await pressButton('Confirm & Explore');
  await waitFor(`!!${find(searchInput)}`, 'results with workers unavailable');
  await evaluate(`${find(searchInput)}.focus()`);
  await cdp('Input.insertText', { text: 'signal' });
  await waitFor(`${find('#search [role=status]')}.textContent.includes('2 occurrences in 1 message')`, 'main-thread fallback search agrees with the worker');
  assert.equal(events.slice(requestsBeforeReload).some(({ params }) => /analyzerWorker-/.test(params.request?.url ?? '')), false, 'fallback can import without the worker bundle');

  const errors = events.filter(({ method }) => method === 'Runtime.exceptionThrown').map(({ params: { exceptionDetails } }) =>
    exceptionDetails.exception?.description ?? exceptionDetails.text,
  );
  assert.deepEqual(errors, []);
  const requests = events.filter(({ method }) => method === 'Network.requestWillBeSent').map(({ params }) => params.request);
  const allowedOrigins = new Set([origin, 'https://fonts.googleapis.com', 'https://fonts.gstatic.com']);
  const unexpectedRequests = requests.filter(({ url }) => /^https?:/.test(url) && !allowedOrigins.has(new URL(url).origin));
  assert.deepEqual(unexpectedRequests.map(({ url }) => url), [], 'no unexpected network destinations during analyzer flows');
  assert.equal(requests.some(({ method, hasPostData }) => method !== 'GET' || hasPostData), false, 'analyzer requests carry no upload body');
  assert.equal(requests.some(({ url }) => /\/assets\/Env3D-/.test(url)), false, 'opening and cancelling the PIN prompt must leave the café chunk unloaded');
  console.log('Café launch boundary and analyzer network requests passed with remote fonts blocked.');
  console.log('Linked import, reduced motion, simulated page visibility, ambient replacement, and worker fallback passed.');
} finally {
  if (chrome?.pid && chrome.exitCode === null && chrome.signalCode === null) {
    const exited = once(chrome, 'exit');
    await closeBrowser?.().catch(() => chrome.kill('SIGTERM'));
    await exited;
  }
  if (vite) await new Promise((resolve) => vite.httpServer.close(resolve));
  await rm(temp, { recursive: true, force: true, maxRetries: 5 });
}
