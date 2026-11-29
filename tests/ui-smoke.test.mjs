import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Script, createContext } from 'node:vm';

const html = readFileSync(new URL('../src/index.html', import.meta.url), 'utf8');
const languageSource = readFileSync(new URL('../src/i18n.js', import.meta.url), 'utf8');
const workerSource = readFileSync(new URL('../src/service-worker.js', import.meta.url), 'utf8');

test('inline application scripts are valid JavaScript', () => {
  const inline = [...html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/g)]
    .filter(([, attributes]) => !/\bsrc\s*=/.test(attributes));
  assert.ok(inline.length > 0);
  for (const [, , script] of inline) new Script(script, { filename: 'src/index.html inline script' });
});

test('Spanish localization parses and translates critical controls', () => {
  const context = createContext({
    window: {},
    document: { documentElement: {}, body: null },
    MutationObserver: class { observe() {} },
  });
  new Script(languageSource).runInContext(context);
  const i18n = context.window.tubeTallyI18n;
  assert.equal(i18n.translate('Good'), 'Bien');
  assert.equal(i18n.translate('Slow'), 'Lento');
  assert.equal(i18n.translate('Fast'), 'Rápido');
  assert.equal(i18n.translate('Invite someone to Tube Tally'), 'Invitar a alguien a Tube Tally');
  assert.equal(i18n.translate('Viewing West 40'), 'Viendo West 40');
  i18n.setLanguage('es');
  assert.equal(context.document.documentElement.lang, 'es');
  i18n.setLanguage('en');
  assert.equal(context.document.documentElement.lang, 'en');
});

test('shared links are passed as URLs, and query and legacy fragment links are accepted', () => {
  assert.match(html, /url\.searchParams\.set\('d'/);
  assert.match(html, /await navigator\.share\(payload\)/);
  assert.match(html, /new URLSearchParams\(window\.location\.search\)\.get\('d'\)/);
  assert.match(html, /fullHash\.substring\(fullHash\.indexOf\('d='\)/);
  assert.match(html, /cbUrl\.searchParams\.set\('cb'/);
  assert.match(html, /encoded\.match\(\/\.\{1,180\}\/g\)/, 'segment the base64url data for Apple Messages');
  assert.match(html, /segments\.join\('\.'\)/, 'segments are separated by dots outside base64url alphabet');
  assert.match(html, /encoded\.substring\(2\)\.replaceAll\('\.', ''\)/,
    'decoder strips URL separators and accepts older unsegmented links');
});

test('personal fields, independent sharing, responsive header and long-press hooks are wired', () => {
  assert.doesNotMatch(html, /id="savedFieldsScopeSelect"|id="authOrganizations"|id="fieldOrganizationSelect"/);
  assert.match(html, /id="accountInviteForm"/);
  assert.match(html, /class="topbar /);
  assert.match(html, /@media \(max-width: 760px\)/);
  assert.match(html, /Shared field opened in view mode/);
  assert.match(html, /url\.searchParams\.delete\('d'\)/);
  assert.match(html, /fieldViz'\)\.addEventListener\('click'/);
  assert.match(html, /openChangeRowDialog\(n, state\.rows\[n\]\)/);
  assert.match(html, /holdTimer = setTimeout/);
  assert.match(html, /Hold to edit/);
  assert.match(workerSource, /'\.\/i18n\.js'/);
});

test('all ten dialogs have visible accessible exit controls and status order matches main buttons', () => {
  const dialogs = [...html.matchAll(/<dialog\b([^>]*)>([\s\S]*?)<\/dialog>/g)];
  assert.equal(dialogs.length, 10, 'audit every dialog, including authentication and confirmations');
  for (const [, attributes, contents] of dialogs) {
    const id = /\bid="([^"]+)"/.exec(attributes)?.[1];
    assert(id, 'dialog needs a stable id');
    assert.match(attributes, /\baria-labelledby="[^"]+"/, `${id} needs an accessible title`);
    if (id === 'authDialog') {
      assert.match(contents, /id="authClose"[^>]*aria-label="Close account dialog"/);
    } else {
      assert.match(contents, /<button[^>]*class="dialog-exit[^"]*"[^>]*data-dialog-close[^>]*aria-label="Close [^"]+"/,
        `${id} needs a visible, labeled X button`);
      assert.match(contents, /class="dialog-heading/, `${id} title must leave room for close control`);
    }
  }

  const editor = dialogs.find(([, a]) => a.includes('id="changeRowDialog"'))?.[2];
  assert(editor, 'row edit dialog exists');
  const order = [...editor.matchAll(/data-change-status="([^"]+)"/g)].map(match => match[1]);
  assert.deepEqual(order, ['red', 'green', 'yellow'], 'row editor must match Slow / Good / Fast');
  assert.match(html, /dialog\.close\('cancel'\)/, 'exit buttons must cancel rather than confirm');
  assert.match(html, /resetConfirmDialog\.returnValue = ''/, 'reset prompt must clear stale confirm state');
  assert.match(html, /savedFieldDeleteDialog\.returnValue = ''/, 'delete prompt must clear stale confirm state');
});

test('sharing offers link, text, and combined formats with explicit share/copy controls', () => {
  assert.match(html, /id="shareDialog"/);
  for (const id of [
    'shareLinkBtn', 'copyShareLinkBtn', 'shareTextBtn', 'copyShareTextBtn',
    'shareBothBtn', 'copyShareBothBtn', 'shareTextPreview',
  ]) {
    assert.match(html, new RegExp('id="' + id + '"'), id + ' must exist');
  }
  assert.match(html, /text: buildReport\(pendingShareData\)/,
    'Native text sharing uses the full row report, not a generic description');
  assert.match(html, /url: buildShareUrl\(pendingShareData\)/,
    'Link sharing uses the compact editable URL');
  assert.match(html, /return buildReport\(data\) \+ '\\n\\n' \+ buildShareUrl\(data\)/,
    'Combined format puts full report then URL together as text');
  assert.match(html, /text: buildCombinedShare\(pendingShareData\)/,
    'Web Share API receives combined report and link as a single text payload');
  assert.match(html, /format === 'both' \? buildCombinedShare\(pendingShareData\)/,
    'Clipboard copy supports combined format');
  assert.match(html, /max-h-\[85dvh\] overflow-y-auto/,
    'Share modal scrolls on small mobile screens');
});

test('incoming share remains view-only through reload until the user chooses edit', () => {
  const importer = html.slice(
    html.indexOf('async function loadFromShareUrl()'),
    html.indexOf('// Share transfers a snapshot')
  );
  assert.doesNotMatch(importer, /showConfirmDialog\(/, 'viewing a shared field never prompts or replaces active work');
  assert.doesNotMatch(importer, /window\.confirm\(/, 'browser confirm during startup can be suppressed on iOS');
  assert.match(importer, /savedFieldReturnState = state/, 'retain original active field during shared preview');
  assert.doesNotMatch(importer, /save\(\)/, 'viewing alone does not overwrite device or cloud drafts');
  const toggle = html.slice(html.indexOf('async function toggleViewMode()'), html.indexOf('// ---------- Saved Fields ----------'));
  assert.match(toggle, /await showConfirmDialog\(/, 'editing prompts before replacing existing local work');
  assert.match(toggle, /if \(savedFieldReturnState && viewModeSource !== 'share'\)/,
    'shared previews must not use the saved-field return path instead of Edit');
  assert.match(importer, /viewMode = true;/, 'incoming share opens in view mode');
  assert.match(importer, /viewModeSource = 'share';/);
  assert.doesNotMatch(importer, /clearShareUrl\(\);\s*save\(\);\s*return true/,
    'sharing URL must not be discarded immediately on import');
  assert.match(html, /if \(viewModeSource === 'share'\) \{[\s\S]*?clearShareUrl\(\)/,
    'shared URL is only cleared when recipient chooses to edit');
  assert.match(html, /void loadFromShareUrl\(\)\.then\(isShared =>/,
    'startup waits for in-app confirmation before rendering the received field');
});

test('history rows open edit with haptic at 500ms, cancel on tap or scroll', () => {
  const start = html.indexOf('        if (!viewMode) {\n          let holdTimer = null;');
  const end = html.indexOf('\n        h.appendChild(d);', start);
  assert.ok(start >= 0 && end > start, 'history interaction handlers exist');
  const listeners = {};
  const timers = new Map();
  let timerId = 0;
  const edits = [];
  const vibrations = [];
  const row = {
    style: {},
    addEventListener(type, callback) { listeners[type] = callback; },
    setAttribute() {},
  };
  const context = createContext({
    d: row, viewMode: false, n: 5, state: { rows: { 5: 'green' } },
    vib(duration) { vibrations.push(duration); },
    openChangeRowDialog(number, status) { edits.push([number, status]); },
    setTimeout(callback, ms) {
      assert.equal(ms, 500);
      const id = ++timerId;
      timers.set(id, callback);
      return id;
    },
    clearTimeout(id) { timers.delete(id); },
  });
  new Script(html.slice(start, end)).runInContext(context);
  const pointer = (x = 10, y = 10) => ({ button: 0, isPrimary: true, clientX: x, clientY: y });
  const fireTimer = () => {
    for (const [id, callback] of [...timers]) { timers.delete(id); callback(); }
  };

  assert.equal(listeners.click, undefined, 'short click must not edit');
  listeners.pointerdown(pointer());
  listeners.pointerup(pointer());
  fireTimer();
  assert.equal(edits.length, 0, 'short tap must not edit');
  listeners.pointerdown(pointer());
  listeners.pointermove(pointer(10, 30));
  fireTimer();
  assert.equal(edits.length, 0, 'scrolling must cancel hold');
  listeners.pointerdown(pointer());
  listeners.pointercancel(pointer());
  fireTimer();
  assert.equal(edits.length, 0, 'cancel must stop hold');
  listeners.pointerdown(pointer());
  fireTimer();
  assert.deepEqual(edits, [[5, 'green']], 'long hold opens editor');
  assert.deepEqual(vibrations, [18], 'haptic fires once at the exact same hold threshold as dialog');
});

test('iPhone install area shows Safari Home Screen instructions, not a disabled install button', () => {
  assert.match(html, /id="iosInstallInstructions"/);
  assert.match(html, /Select Add to Home Screen\./);
  assert.match(html, /Turn on Open as Web App/);
  assert.match(html, /isAppleMobile && state !== 'installed'/);
  assert.match(html, /installBtnEl\.classList\.toggle\('hidden', isAppleMobile\)/);
  assert.match(html, /isSafariOnAppleMobile/);
  assert.equal(languageSource.includes('Selecciona Añadir a pantalla de inicio.'), true);
  assert.match(workerSource, /tubetally-runtime-v15/);
});
