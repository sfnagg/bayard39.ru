// Проверяем тот самый скрипт, который подключён на страницах сайта.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const root = path.join(__dirname, '..');
const script = fs.readFileSync(path.join(root, 'js/site.js'), 'utf8');

function page(url, referrer = '', visibilityState = 'visible', navigator = {}) {
  const calls = [];
  const listeners = {};
  const document = {
    querySelector: () => null, referrer, visibilityState,
    addEventListener: (key, fn) => { listeners[key] = fn; },
    removeEventListener: key => { delete listeners[key]; }
  };
  const fetch = (target, options) => {
    calls.push({target, options});
    return Promise.resolve();
  };
  vm.runInNewContext(script, {document, location: new URL(url), navigator, window: {fetch}, fetch, URL});
  return {calls, listeners, document};
}

test('все страницы карты подключают счётчик один раз', () => {
  const sitemap = fs.readFileSync(path.join(root, 'sitemap.xml'), 'utf8');
  const urls = Array.from(sitemap.matchAll(/<loc>(.*?)<\/loc>/g), m => m[1]);
  assert.ok(urls.length > 0);
  for (const url of urls) {
    const file = new URL(url).pathname === '/' ? 'index.html' : new URL(url).pathname;
    const html = fs.readFileSync(path.join(root, file), 'utf8');
    assert.equal(html.match(/src="[^"]*js\/site\.js"/g)?.length, 1);
    const {calls} = page(url + '?private=123#secret', 'https://ya.ru/?text=private');
    assert.equal(calls.length, 1);
    const {target, options} = calls[0];
    assert.equal(target, 'https://admin.bayard39.ru/api/site-event');
    assert.equal(options.credentials, 'omit');
    assert.equal(options.referrerPolicy, 'no-referrer');
    const code = file === 'index.html' ? 'home' : path.basename(file, '.html');
    assert.equal(options.body, code + '|yandex|view');
  }
});

test('переходы из ИИ-сервисов отделены от поиска, адреса и метки не передаются', () => {
  const url = 'https://www.bayard39.ru/';
  const tag = url + '?utm_source=';
  const cases = [
    [url, 'https://chatgpt.com/c/private', 'chatgpt'],
    [url, 'https://chat.openai.com/', 'chatgpt'],
    [url, 'https://www.perplexity.ai/search/private', 'perplexity'],
    [url, 'https://alice.yandex.ru/chat/private', 'alice'],
    [url, 'https://gemini.google.com/app/private', 'gemini'],
    [url, 'https://claude.ai/', 'ai'],
    [url, 'https://copilot.microsoft.com/', 'ai'],
    [url, 'https://chat.deepseek.com/', 'ai'],
    // Обычный поиск и похожие домены не считаем переходами из ИИ.
    [url, 'https://yandex.ru/search/?text=private', 'yandex'],
    [url, 'https://www.google.com/search?q=private', 'google'],
    [url, 'https://notchatgpt.com/', 'other'],
    [url, 'https://chatgpt.com.invalid/', 'other'],
    // Метка нужна, только если браузер скрыл источник.
    [tag + 'chatgpt.com', '', 'chatgpt'],
    [tag + 'ChatGPT.com&utm_medium=private', '', 'chatgpt'],
    [tag + 'private', '', 'direct'],
    [tag + 'google', '', 'direct'],
    [tag + '%E0%A4%A', '', 'direct'],
    [tag + 'chatgpt.com', 'https://t.me/', 'telegram'],
    [tag + 'chatgpt.com', url, 'internal']
  ];
  for (const [target, referrer, code] of cases)
    assert.deepEqual(page(target, referrer).calls.map(c => c.options.body), ['home|' + code + '|view'], target + ' ← ' + referrer);
});

test('фоновые, локальные страницы и отказ от отслеживания', () => {
  const url = 'https://www.bayard39.ru/';
  const p = page(url, 'https://www.google.com/search?q=private', 'hidden');
  assert.equal(p.calls.length, 0);
  p.document.visibilityState = 'visible';
  p.listeners.visibilitychange();
  assert.equal(p.listeners.visibilitychange, undefined);
  assert.equal(p.calls[0].options.body, 'home|google|view');
  for (const prefs of [{doNotTrack:'1'}, {globalPrivacyControl:true}])
    assert.equal(page(url, '', 'visible', prefs).calls.length, 0);
  for (const u of ['http://localhost/', url + '404.html', 'https://bayard39.ru.invalid/'])
    assert.equal(page(u).calls.length, 0);
});

test('внутренний переход и клики по контактам не раскрывают адресов', () => {
  const p = page('https://bayard39.ru/compani/contacts.html','https://www.bayard39.ru/');
  for (const link of ['tel:+123', 'mailto:test@example.org', 'https://t.me/person',
                      'https://wa.me/123?text=test', 'https://t.me.invalid/']) {
    p.listeners.click({target:{closest:()=>new URL(link)},isTrusted:true});
  }
  assert.deepEqual(p.calls.map(c=>c.options.body), ['view','phone','email','telegram','whatsapp']
    .map(event=>'contacts|internal|'+event));
});

function withStorage(storage, initialConsent = null, options = {}) {
  const events = [], controls = {}, listeners = {};
  const button = () => ({
    setAttribute() {}, focus() {}, addEventListener(name, fn) { this[name] = fn; }
  });
  const footer = {appendChild(el) { controls.settings = el; }};
  const box = { ...button(), querySelector(key) { return controls[key] = button(); } };
  const document = {
    querySelector: key => key === '.footer' ? footer : null, referrer: '', visibilityState: 'visible',
    addEventListener() {}, removeEventListener() {}, body: {appendChild() {}},
    createElement: tag => tag === 'button' ? button() : box
  };
  const key = 'bayard.visitor.v1';
  if (initialConsent) storage.set(key, JSON.stringify(initialConsent));
  const localStorage = {
    getItem: k => storage.get(k) || null, removeItem: k => storage.delete(k),
    setItem(k, v) { if (options.block) throw new Error('недоступно'); storage.set(k, v); }
  };
  const fetch = (_, opt) => {events.push(opt.body); return Promise.resolve({status: 204});};
  const window = {fetch, crypto: require('node:crypto').webcrypto, localStorage,
    addEventListener(name, fn) { listeners[name] = fn; }};
  vm.runInNewContext(script, {document, location: new URL('https://www.bayard39.ru/'),
    navigator: options.navigator || {}, window, fetch, URL});
  return {events, box, storage, key, listeners, controls};
}

test('случайный код появляется только по согласию и сохраняется между просмотрами', async () => {
  const first = withStorage(new Map());
  assert.equal(first.storage.size, 0);
  assert.deepEqual(first.events, ['home|direct|view']);
  assert.equal(first.box.hidden, true);
  first.controls.settings.click();
  assert.equal(first.box.hidden, false);
  first.controls['.visitor-yes'].click();
  const id = JSON.parse(first.storage.get(first.key)).code;
  assert.match(id, /^[a-f0-9]{32}$/);
  assert.deepEqual(first.events, ['home|direct|view', 'visitor|' + id]);
  await new Promise(resolve => setImmediate(resolve));
  const next = withStorage(first.storage);
  assert.equal(next.box.hidden, true);
  assert.deepEqual(next.events, ['home|direct|view']);
  const otherDay = withStorage(first.storage, {code:id, day:'2025-01-01', until:Date.now()+10000});
  assert.deepEqual(otherDay.events, first.events);
  next.controls.settings.click();
  next.controls['.visitor-no'].click();
  await new Promise(resolve => setImmediate(resolve));
  assert.ok(!first.storage.get(first.key).includes(id));
  const after = withStorage(next.storage);
  assert.equal(after.box.hidden, true);
  assert.deepEqual(after.events, ['home|direct|view']);
});

test('отказ и запрет записи не создают кода, просроченный код не уходит на сервер', () => {
  const first = withStorage(new Map());
  first.controls.settings.click();
  first.controls['.visitor-no'].click();
  assert.equal(JSON.parse(first.storage.get(first.key)).code, null);
  const blocked = withStorage(new Map(), null, {block:true});
  blocked.controls.settings.click();
  blocked.controls['.visitor-yes'].click();
  assert.deepEqual(blocked.events, ['home|direct|view']);
  const expired = withStorage(new Map(), {code:'c'.repeat(32), until:Date.now()-1});
  assert.equal(expired.storage.size, 0);
  assert.equal(expired.box.hidden, true);
  assert.deepEqual(expired.events, ['home|direct|view']);
});

test('очистка хранилища в другой вкладке не открывает настройки статистики', () => {
  const page = withStorage(new Map(), {code:null, until:Date.now()+10000});
  page.storage.clear();
  for (const key of [page.key, null]) {
    page.listeners.storage({key});
    assert.equal(page.box.hidden, true);
  }
});

test('запрет отслеживания имеет приоритет и при ранее данном согласии', () => {
  for (const navigator of [{doNotTrack:'1'}, {globalPrivacyControl:true}]) {
    const p = withStorage(new Map(), {code:'f'.repeat(32),until:Date.now()+10000}, {navigator});
    assert.deepEqual(p.events, []);
  }
});
