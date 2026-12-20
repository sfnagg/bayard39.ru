/* Мобильное меню и кнопка «наверх».
   Раньше это тянуло jQuery + Bootstrap 3 + mCustomScrollbar (~500 КБ)
   ради одного тоггла. Здесь то же самое без зависимостей. */
(function () {
  'use strict';

  // Сцену «объекты под охраной» грузим только там, где под неё есть место
  if (document.querySelector('.sh, .sh-mini')) {
    var scene = document.createElement('script');
    scene.src = document.currentScript.src.replace('site.js', 'scroll-hero.js');
    document.head.appendChild(scene);
  }

  document.addEventListener('DOMContentLoaded', function () {
    var trigger = document.querySelector('.cd-bouncy-nav-trigger');
    var modal = document.querySelector('.cd-bouncy-nav-modal');

    if (trigger && modal) {
      var busy = false;

      // текущая страница — подсветкой, телефон — кнопкой под списком
      modal.querySelectorAll('.cd-bouncy-nav a').forEach(function (a) {
        if (a.pathname.replace(/index\.html$/, '') === location.pathname.replace(/index\.html$/, '')) a.setAttribute('aria-current', 'page');
      });
      var phone = document.querySelector('.site-header .header-phone');
      if (phone) modal.querySelector('nav').appendChild(phone.cloneNode(true));

      var toggle = function (open) {
        if (busy) return;
        busy = true;

        trigger.setAttribute('aria-expanded', String(open));
        modal.classList.toggle('fade-in', open);
        modal.classList.toggle('fade-out', !open);

        var settled = false;
        var done = function () {
          if (settled) return;
          settled = true;
          modal.classList.toggle('is-visible', open);
          if (!open) modal.classList.remove('fade-out');
          busy = false;
          if (open) {
            var first = modal.querySelector('a');
            if (first) first.focus();
          } else {
            trigger.focus();
          }
        };

        var last = modal.querySelector('li:last-child');
        if (last) last.addEventListener('animationend', done, { once: true });
        // страховка: если анимация не сработала, меню всё равно не залипнет
        setTimeout(done, 700);
      };

      trigger.addEventListener('click', function () { toggle(true); });

      modal.addEventListener('click', function (e) {
        if (e.target === modal || e.target.closest('.cd-close') || e.target.closest('a[href]')) {
          toggle(false);
        }
      });

      document.addEventListener('keydown', function (e) {
        if (e.key === 'Escape' && modal.classList.contains('is-visible')) toggle(false);
      });
    }

    var top = document.querySelector('.to-top');
    if (top) {
      var onScroll = function () {
        top.classList.toggle('show', window.scrollY > 400);
      };
      window.addEventListener('scroll', onScroll, { passive: true });
      onScroll();
    }

    // Интерактивный Lightbox для благодарственных писем
    var lettersLinks = document.querySelectorAll('.letters a');
    if (lettersLinks.length > 0) {
      var modal = document.createElement('dialog');
      modal.className = 'letter-lightbox';
      modal.innerHTML = '<div class="letter-lightbox-content">' +
        '<button type="button" class="letter-lightbox-close" aria-label="Закрыть">&times;</button>' +
        '<img src="" alt="" class="letter-lightbox-img">' +
        '<p class="letter-lightbox-caption"></p>' +
        '</div>';
      document.body.appendChild(modal);

      var modalImg = modal.querySelector('.letter-lightbox-img');
      var modalCaption = modal.querySelector('.letter-lightbox-caption');
      var closeBtn = modal.querySelector('.letter-lightbox-close');

      var closeModal = function () {
        modal.classList.remove('is-open');
        setTimeout(function () {
          if (modal.open) modal.close();
        }, 200);
      };

      closeBtn.addEventListener('click', closeModal);
      modal.addEventListener('click', function (e) {
        if (e.target === modal) closeModal();
      });

      lettersLinks.forEach(function (link) {
        link.removeAttribute('target');
        link.addEventListener('click', function (e) {
          if (e.ctrlKey || e.metaKey || e.shiftKey) return;
          e.preventDefault();
          var href = link.getAttribute('href');
          var note = link.closest('li') ? link.closest('li').querySelector('.note') : null;
          var captionText = note ? note.textContent.trim() : '';

          modalImg.src = href;
          modalImg.alt = captionText;
          modalCaption.textContent = captionText;

          if (typeof modal.showModal === 'function') {
            modal.showModal();
            requestAnimationFrame(function () {
              modal.classList.add('is-open');
            });
          } else {
            window.open(href, '_blank');
          }
        });
      });
    }

    // Кинематографичный Scroll Reveal для ключевых блоков
    if ('IntersectionObserver' in window && !window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      var revealTargets = document.querySelectorAll(
        '.fact, .card, .letters li, .price-strip, .section > h2, .contact-list, details'
      );
      if (revealTargets.length > 0) {
        var revealObserver = new IntersectionObserver(function (entries, observer) {
          entries.forEach(function (entry) {
            if (entry.isIntersecting) {
              entry.target.classList.add('is-revealed');
              observer.unobserve(entry.target);
            }
          });
        }, {
          threshold: 0.08,
          rootMargin: '0px 0px -30px 0px'
        });

        revealTargets.forEach(function (el) {
          el.classList.add('reveal-on-scroll');
          revealObserver.observe(el);
        });
      }
    }
  });
})();

/* Просмотры и действия без идентификатора посетителя. */
(function () {
  'use strict';
  if (!['https://www.bayard39.ru', 'https://bayard39.ru'].includes(location.origin)) return;
  // Удаляем запись прежнего счётчика повторных визитов.
  try { window.localStorage.removeItem('bayard.visitor.v1'); } catch (_) { /* Хранилище недоступно. */ }
  if (navigator.doNotTrack === '1' || navigator.globalPrivacyControl || !window.fetch) return;

  const path = location.pathname;
  const match = /^\/compani\/(about|contacts|price|services|vacan|ohrana-(?:ofisa|sklada|magazina|stroyki|meropriyatiy))\.html$/.exec(path);
  const page = path === '/' || path === '/index.html' ? 'home' : match && match[1];
  if (!page) return;

  function aiSource(host) {
    if (/(^|\.)(chatgpt\.com|chat\.openai\.com)$/.test(host)) return 'chatgpt';
    if (/(^|\.)perplexity\.ai$/.test(host)) return 'perplexity';
    if (host === 'alice.yandex.ru') return 'alice';
    if (host === 'gemini.google.com') return 'gemini';
    if (/(^|\.)(claude\.ai|copilot\.microsoft\.com|copilot\.com|deepseek\.com|grok\.com|giga\.chat|mistral\.ai)$/.test(host)) return 'ai';
    return null;
  }

  function source() {
    if (!document.referrer) {
      // ChatGPT помечает ссылки utm_source=chatgpt.com. Саму метку не передаём, только код.
      const tag = new URL(location.href).searchParams.get('utm_source') || '';
      return aiSource(tag.toLowerCase()) || 'direct';
    }
    let host;
    try { host = new URL(document.referrer).hostname; } catch (_) { return 'other'; }
    if (host === 'bayard39.ru' || host === 'www.bayard39.ru') return 'internal';
    // Раньше поисковиков: Алиса и Gemini живут на их поддоменах.
    const ai = aiSource(host);
    if (ai) return ai;
    if (/(^|\.)yandex\.(ru|com|by|kz|uz)$/.test(host) || host === 'ya.ru') return 'yandex';
    if (/(^|\.)google\.(ru|com|by|kz|de|co\.uk)$/.test(host)) return 'google';
    if (/(^|\.)bing\.com$/.test(host)) return 'bing';
    if (/(^|\.)2gis\.ru$/.test(host)) return '2gis';
    if (/(^|\.)(telegram\.org|t\.me)$/.test(host)) return 'telegram';
    if (/(^|\.)vk\.(com|ru)$/.test(host)) return 'vk';
    return 'other';
  }

  const from = source();
  function record(event) {
    fetch('https://admin.bayard39.ru/api/site-event', {
      method: 'POST', credentials: 'omit', referrerPolicy: 'no-referrer',
      keepalive: true, redirect: 'error', body: [page, from, event].join('|')
    }).catch(function () { /* Сбой счётчика не должен мешать посетителю. */ });
  }

  // Фоновую вкладку учитываем один раз, когда её впервые увидели.
  function visible() {
    if (document.visibilityState !== 'visible') return;
    document.removeEventListener('visibilitychange', visible);
    record('view');
  }
  document.addEventListener('visibilitychange', visible);
  visible();
  document.addEventListener('click', function (e) {
    const link = e.target.closest('a[href]');
    if (!link || e.defaultPrevented || !e.isTrusted) return;
    if (link.protocol === 'tel:') record('phone');
    else if (link.protocol === 'mailto:') record('email');
    else if (link.hostname === 't.me') record('telegram');
    else if (link.hostname === 'wa.me') record('whatsapp');
  });
})();
