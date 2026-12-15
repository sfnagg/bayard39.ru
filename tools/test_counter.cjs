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
