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

test('счётчик удаляет прежний код, не добавляет кнопку и не отправляет код', () => {
  for (const navigator of [{}, {doNotTrack:'1'}, {globalPrivacyControl:true}]) {
    const key = 'bayard.visitor.v1';
    const storage = new Map([[key, JSON.stringify({code:'a'.repeat(32), until:Date.now()+10000})]]);
    const events = [];
    const fetch = (_, opt) => { events.push(opt.body); return Promise.resolve(); };
    const window = {fetch, crypto: require('node:crypto').webcrypto, localStorage: {
      getItem: k => storage.get(k), removeItem: k => storage.delete(k)
    }};
    const document = {
      querySelector: key => key === '.footer' ? {} : null, referrer: '', visibilityState: 'visible',
      addEventListener() {}, removeEventListener() {},
      createElement: tag => assert.fail('Лишний элемент счётчика: ' + tag)
    };
    vm.runInNewContext(script, {document, location: new URL('https://www.bayard39.ru/'),
      navigator, window, fetch, URL});
    assert.equal(storage.has(key), false);
    assert.deepEqual(events, navigator.doNotTrack || navigator.globalPrivacyControl ? [] : ['home|direct|view']);
  }
});
