/**
 * Vantelyo header widgets (home page)
 * -----------------------------------
 * Masrawy-style info strip: most read, archive, prayer times (Casablanca),
 * currency rates and gold price. Everything is client-side and degrades
 * gracefully when a network source is unavailable.
 */
(function () {
  'use strict';

  var ROOT = (function () {
    var brand = document.querySelector('.nav-brand a');
    if (!brand) return '/';
    try { return new URL(brand.getAttribute('href'), location.href).pathname.replace(/[^/]*$/, ''); } catch (e) { return '/'; }
  })();

  var TZ = 'Africa/Casablanca';
  var LAT = 33.5731;
  var LNG = -7.5898;

  var LABELS = {
    en: {
      mostread: 'Most read', archive: 'Archive', prayer: 'Prayer times', currency: 'Currency rates', gold: 'Gold price', matches: 'Match times', gym: 'Gym coach',
      noMatches: 'No matches added yet.',
      unavailable: 'Unavailable right now.', loading: 'Loading…', indicative: 'Indicative times for Casablanca, Morocco.',
      fajr: 'Fajr', sunrise: 'Sunrise', dhuhr: 'Dhuhr', asr: 'Asr', maghrib: 'Maghrib', isha: 'Isha',
      perGram: 'per gram', ounce: 'ounce', articles: 'articles', source: 'Sources: open.er-api.com, gold-api.com', today: 'Today', updated: 'Last update',
      remaining: 'Time left before', hours: 'hours', minutesShort: 'min', seconds: 'sec', more: 'More'
    },
    fr: {
      mostread: 'Les plus lus', archive: 'Archives', prayer: 'Heures de prière', currency: 'Taux de change', gold: "Prix de l'or", matches: 'Programme des matchs', gym: 'Coach sportif',
      noMatches: 'Aucun match ajouté pour le moment.',
      unavailable: 'Indisponible pour le moment.', loading: 'Chargement…', indicative: 'Horaires indicatifs pour Casablanca, Maroc.',
      fajr: 'Fajr', sunrise: 'Lever', dhuhr: 'Dohr', asr: 'Asr', maghrib: 'Maghrib', isha: 'Icha',
      perGram: 'le gramme', ounce: 'once', articles: 'articles', source: 'Sources : open.er-api.com, gold-api.com', today: "Aujourd'hui", updated: 'Dernière mise à jour',
      remaining: 'Temps restant avant', hours: 'heures', minutesShort: 'min', seconds: 'sec', more: 'Plus'
    },
    ar: {
      mostread: 'الأكثر قراءة', archive: 'الأرشيف', prayer: 'مواقيت الصلاة', currency: 'أسعار العملات', gold: 'أسعار الذهب', matches: 'مواعيد المباريات', gym: 'مدربك الرياضي',
      noMatches: 'لا توجد مباريات مضافة حاليا.',
      unavailable: 'غير متاح حاليا.', loading: 'جاري التحميل…', indicative: 'مواقيت تقريبية لمدينة الدار البيضاء، المغرب.',
      fajr: 'الفجر', sunrise: 'الشروق', dhuhr: 'الظهر', asr: 'العصر', maghrib: 'المغرب', isha: 'العشاء',
      perGram: 'للغرام', ounce: 'أونصة', articles: 'مقالات', source: 'المصادر: open.er-api.com، gold-api.com', today: 'اليوم', updated: 'آخر تحديث',
      remaining: 'باقي على', hours: 'ساعة', minutesShort: 'دقيقة', seconds: 'ثانية', more: 'المزيد'
    }
  };

  function lang() {
    try { if (typeof getLang === 'function') return getLang(); } catch (e) {}
    return 'ar';
  }

  function labels() {
    return LABELS[lang()] || LABELS.en;
  }

  function esc(value) {
    return String(value == null ? '' : value)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }

  function locale() {
    var l = lang();
    return l === 'fr' ? 'fr-FR' : l === 'ar' ? 'ar-MA' : 'en-US';
  }

  var blogPromise = null;
  function loadBlog() {
    if (!blogPromise) {
      blogPromise = fetch(ROOT + '_data/blog.json?v=' + Date.now(), { cache: 'no-store' })
        .then(function (r) { return r.ok ? r.json() : { posts: [] }; })
        .then(function (d) { return (d.posts || []).filter(function (p) { return p.status !== 'draft'; }); })
        .catch(function () { return []; });
    }
    return blogPromise;
  }

  // ---------------------------------------------------------------- panels
  function pad(n) { return String(n).padStart(2, '0'); }

  function clockParts(totalSeconds) {
    var sec = Math.max(0, Math.floor(totalSeconds));
    return { h: pad(Math.floor(sec / 3600)), m: pad(Math.floor((sec % 3600) / 60)), s: pad(sec % 60) };
  }

  var countdownTimer = null;
  function stopCountdown() {
    if (countdownTimer) { clearInterval(countdownTimer); countdownTimer = null; }
  }

  function startCountdown() {
    stopCountdown();
    var el = document.querySelector('[data-countdown]');
    if (!el) return;
    var remaining = Number(el.getAttribute('data-countdown')) || 0;
    countdownTimer = setInterval(function () {
      remaining = Math.max(0, remaining - 1);
      var c = clockParts(remaining);
      var boxes = el.querySelectorAll('.pp-box strong');
      if (boxes.length === 3) { boxes[0].textContent = c.h; boxes[1].textContent = c.m; boxes[2].textContent = c.s; }
      if (remaining <= 0 || !document.body.contains(el)) stopCountdown();
    }, 1000);
  }

  function prayerHtml() {
    var L = labels();
    var P = window.VantelyoPrayer;
    if (!P) return '<p class="info-note">' + esc(L.unavailable) + '</p>';
    var c = P.savedCity();
    var nx = P.next(new Date(), c.lat, c.lng);
    var hijri = window.VantelyoDates ? window.VantelyoDates.hijri(new Date(), lang()) : '';
    var cityName = c[lang()] || c.ar;
    var country = lang() === 'ar' ? 'المغرب' : lang() === 'fr' ? 'Maroc' : 'Morocco';
    var clock = clockParts(nx.diff * 60);
    return '<div class="prayer-pop">' +
      '<div class="prayer-pop-date">' + esc(hijri) + '</div>' +
      '<div class="prayer-pop-city">' + esc(cityName) + ' - ' + esc(country) + '</div>' +
      '<div class="prayer-pop-label">' + esc(L.remaining) + ' ' + esc(L[nx.key] || nx.key) + '</div>' +
      '<div class="prayer-pop-clock" data-countdown="' + Math.round(nx.diff * 60) + '">' +
        '<span class="pp-box"><strong>' + clock.h + '</strong><small>' + esc(L.hours) + '</small></span>' +
        '<span class="pp-sep">:</span>' +
        '<span class="pp-box"><strong>' + clock.m + '</strong><small>' + esc(L.minutesShort) + '</small></span>' +
        '<span class="pp-sep">:</span>' +
        '<span class="pp-box"><strong>' + clock.s + '</strong><small>' + esc(L.seconds) + '</small></span>' +
      '</div>' +
      '<a class="prayer-pop-more" href="' + ROOT + 'prayer-times.html">' + esc(L.more) + ' <span aria-hidden="true">‹</span></a>' +
    '</div>';
  }

  function readSnapshot(key) {
    try { return JSON.parse(localStorage.getItem(key) || 'null'); } catch (e) { return null; }
  }

  function deltasFor(key, values) {
    var stored = readSnapshot(key);
    var today = new Date().toISOString().slice(0, 10);
    var deltas = {};
    if (stored && stored.values) {
      Object.keys(values).forEach(function (code) {
        var prev = Number(stored.values[code]);
        if (prev) deltas[code] = ((values[code] - prev) / prev) * 100;
      });
    }
    if (!stored || stored.date !== today) {
      try { localStorage.setItem(key, JSON.stringify({ date: today, values: values })); } catch (e) {}
    }
    return deltas;
  }

  function deltaHtml(pct) {
    if (pct == null || isNaN(pct) || Math.abs(pct) < 0.01) return '';
    return ' <small class="fx-delta ' + (pct > 0 ? 'fx-up' : 'fx-down') + '">' +
      (pct > 0 ? '▲' : '▼') + ' ' + Math.abs(pct).toFixed(2) + '%</small>';
  }

  function currencyHtml() {
    var L = labels();
    return new Promise(function (resolve) {
      fetch('https://open.er-api.com/v6/latest/MAD')
        .then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); })
        .then(function (data) {
          var rates = data.rates || {};
          var codes = ['USD', 'EUR', 'GBP', 'SAR'];
          var names = { USD: 'US dollar', EUR: 'Euro', GBP: 'British pound', SAR: 'Saudi riyal' };
          var values = {};
          codes.forEach(function (code) { if (rates[code]) values[code] = 1 / rates[code]; });
          var deltas = deltasFor('vantelyo-fx-last', values);
          var rows = codes.filter(function (code) { return values[code]; }).map(function (code) {
            return '<div class="info-row"><span>1 ' + code + ' · ' + esc(names[code]) + '</span><strong>' +
              values[code].toFixed(2) + ' MAD' + deltaHtml(deltas[code]) + '</strong></div>';
          }).join('');
          var updated = data.time_last_update_utc
            ? new Date(data.time_last_update_utc).toLocaleString(locale(), { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })
            : '';
          resolve('<h3 class="info-title">' + esc(L.currency) + '</h3><div class="info-grid">' + rows + '</div>' +
            '<a class="info-more" href="' + ROOT + 'currency.html">' + esc(L.more) + ' →</a>' +
            '<p class="info-note">' + (updated ? esc(L.updated) + ': ' + esc(updated) + ' · ' : '') + esc(L.source) + '</p>');
        })
        .catch(function () {
          resolve('<h3 class="info-title">' + esc(L.currency) + '</h3><p class="info-note">' + esc(L.unavailable) + '</p>');
        });
    });
  }

  function goldHtml() {
    var L = labels();
    return new Promise(function (resolve) {
      fetch('https://api.gold-api.com/price/XAU')
        .then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); })
        .then(function (data) {
          var ounce = Number(data.price || 0);
          if (!ounce) throw new Error('no price');
          return fetch('https://open.er-api.com/v6/latest/MAD').then(function (r) { return r.ok ? r.json() : {}; }).then(function (ratesData) {
            var madPerUsd = ratesData && ratesData.rates && ratesData.rates.USD ? 1 / ratesData.rates.USD : null;
            var gramUsd = ounce / 31.1035;
            var gramMad = madPerUsd ? gramUsd * madPerUsd : null;
            var deltas = deltasFor('vantelyo-gold-last', { XAU: ounce });
            var rows = '<div class="info-row"><span>' + esc(L.ounce) + '</span><strong>$' + ounce.toFixed(2) + deltaHtml(deltas.XAU) + '</strong></div>' +
              '<div class="info-row"><span>' + esc(L.perGram) + '</span><strong>$' + gramUsd.toFixed(2) + (gramMad ? ' · ' + gramMad.toFixed(0) + ' MAD' : '') + '</strong></div>';
            resolve('<h3 class="info-title">' + esc(L.gold) + '</h3><div class="info-grid">' + rows + '</div>' +
              '<a class="info-more" href="' + ROOT + 'gold.html">' + esc(L.more) + ' →</a>' +
              '<p class="info-note">' + esc(L.source) + '</p>');
          });
        })
        .catch(function () {
          resolve('<h3 class="info-title">' + esc(L.gold) + '</h3><p class="info-note">' + esc(L.unavailable) + '</p>');
        });
    });
  }

  function matchesHtml() {
    var L = labels();
    var today = new Date().toISOString().slice(0, 10);
    var localeStr = locale();
    return fetch('https://www.thesportsdb.com/api/v1/json/123/eventsday.php?d=' + today + '&s=Soccer')
      .then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); })
      .then(function (data) {
        var events = (data.events || []).slice(0, 12);
        if (!events.length) {
          return '<h3 class="info-title">' + esc(L.matches) + '</h3><p class="info-note">' + esc(L.noMatches) + '</p>' + '<a class="info-more" href="' + ROOT + 'matches.html">' + esc(L.more) + ' →</a>';
        }
        var rows = events.map(function (m) {
          var line = esc(m.strHomeTeam || '') + ' × ' + esc(m.strAwayTeam || '');
          var extra = [];
          if (m.intHomeScore != null && m.intAwayScore != null) extra.push(esc(m.intHomeScore + ' - ' + m.intAwayScore));
          if (m.strLeague) extra.push(esc(m.strLeague));
          if (m.strTime) {
            var date = new Date(today + 'T' + String(m.strTime).slice(0, 8) + 'Z');
            if (!isNaN(date.getTime())) extra.push(esc(date.toLocaleTimeString(localeStr, { timeZone: TZ, hour: '2-digit', minute: '2-digit' })));
          }
          return '<li><strong>' + line + '</strong>' + (extra.length ? ' · ' + extra.join(' · ') : '') + '</li>';
        }).join('');
        return '<h3 class="info-title">' + esc(L.matches) + ' · ' + esc(L.today) + '</h3><ul class="info-list">' + rows + '</ul>' +
          '<a class="info-more" href="' + ROOT + 'matches.html">' + esc(L.more) + ' →</a><p class="info-note">Powered by TheSportsDB</p>';
      })
      .catch(function () {
        return '<h3 class="info-title">' + esc(L.matches) + '</h3><p class="info-note">' + esc(L.noMatches) + '</p>' + '<a class="info-more" href="' + ROOT + 'matches.html">' + esc(L.more) + ' →</a>';
      });
  }

  function mostReadHtml() {
    var L = labels();
    var views = {};
    try { views = JSON.parse(localStorage.getItem('vantelyo-views') || '{}'); } catch (e) {}
    return loadBlog().then(function (posts) {
      var ranked = posts.slice().sort(function (a, b) {
        return (views[b.slug] || 0) - (views[a.slug] || 0) || String(b.date).localeCompare(String(a.date));
      }).slice(0, 6);
      var list = ranked.map(function (p, i) {
        var url = 'blog/' + (p.static ? String(p.slug) + '.html' : 'post.html?slug=' + encodeURIComponent(p.slug));
        return '<li><a href="' + esc(url) + '">' + esc(p.title) + '</a></li>';
      }).join('');
      return '<h3 class="info-title">' + esc(L.mostread) + '</h3><ol class="info-list">' + list + '</ol>' +
        '<a class="info-more" href="' + ROOT + 'blog/index.html">' + esc(L.more) + ' →</a>';
    });
  }

  function archiveHtml() {
    var L = labels();
    return loadBlog().then(function (posts) {
      var months = {};
      posts.forEach(function (p) {
        var key = String(p.date || '').slice(0, 7);
        if (!key) return;
        months[key] = (months[key] || 0) + 1;
      });
      var keys = Object.keys(months).sort().reverse().slice(0, 12);
      var list = keys.map(function (key) {
        var label = new Intl.DateTimeFormat(locale(), { month: 'long', year: 'numeric' }).format(new Date(key + '-01T12:00:00Z'));
        return '<li><a href="blog/index.html?month=' + key + '">' + esc(label) + '</a> <span class="info-count">' + months[key] + '</span></li>';
      }).join('');
      return '<h3 class="info-title">' + esc(L.archive) + '</h3><ul class="info-list">' + list + '</ul>' +
        '<a class="info-more" href="' + ROOT + 'blog/index.html">' + esc(L.more) + ' →</a>';
    });
  }

  // ---------------------------------------------------------------- strip
  function renderLabels() {
    var L = labels();
    document.querySelectorAll('[data-info-btn]').forEach(function (btn) {
      var key = btn.getAttribute('data-info-btn');
      btn.textContent = L[key] || key;
    });
  }

  function openPanel(name, force) {
    var panel = document.getElementById('infoPanel');
    if (!panel) return;
    var active = panel.getAttribute('data-open') === name;
    if (active && force) return;
    if (active) {
      panel.hidden = true;
      panel.removeAttribute('data-open');
      stopCountdown();
      return;
    }
    panel.hidden = false;
    panel.setAttribute('data-open', name);
    panel.innerHTML = '<div class="container"><div class="info-panel-inner" data-panel-body>' + esc(labels().loading) + '</div></div>';
    var body = panel.querySelector('[data-panel-body]');
    var result = name === 'prayer' ? prayerHtml()
      : name === 'currency' ? currencyHtml()
      : name === 'gold' ? goldHtml()
      : name === 'matches' ? matchesHtml()
      : name === 'mostread' ? mostReadHtml()
      : name === 'archive' ? archiveHtml()
      : '';
    Promise.resolve(result).then(function (html) {
      body.innerHTML = html;
      if (name === 'prayer') startCountdown();
    });
  }

  var hoverTimer = null;
  var canHover = !window.matchMedia || window.matchMedia('(hover: hover)').matches;
  function openSoon(name) {
    clearTimeout(hoverTimer);
    hoverTimer = setTimeout(function () { openPanel(name, true); }, 120);
  }
  function closeSoon() {
    clearTimeout(hoverTimer);
    hoverTimer = setTimeout(function () {
      var panel = document.getElementById('infoPanel');
      if (panel && !panel.hidden) {
        panel.hidden = true;
        panel.removeAttribute('data-open');
        stopCountdown();
      }
    }, 260);
  }
  document.addEventListener('mouseover', function (e) {
    if (!canHover) return;
    if (e.target.closest('#infoPanel')) { clearTimeout(hoverTimer); return; }
    var btn = e.target.closest('[data-info-btn]');
    if (btn) openSoon(btn.getAttribute('data-info-btn'));
  });
  document.addEventListener('mouseout', function (e) {
    if (!canHover) return;
    if (e.target.closest('[data-info-btn]') || e.target.closest('#infoPanel')) closeSoon();
  });

  var INFO_URLS = {
    mostread: ROOT + 'blog/index.html',
    archive: ROOT + 'blog/index.html',
    prayer: ROOT + 'prayer-times.html',
    currency: ROOT + 'currency.html',
    gold: ROOT + 'gold.html',
    matches: ROOT + 'matches.html',
    gym: ROOT + 'gym.html'
  };

  document.addEventListener('click', function (e) {
    var btn = e.target.closest('[data-info-btn]');
    if (btn) {
      var target = INFO_URLS[btn.getAttribute('data-info-btn')];
      if (target) location.href = target;
      return;
    }
    if (!e.target.closest('#infoPanel')) {
      var panel = document.getElementById('infoPanel');
      if (panel && !panel.hidden) { panel.hidden = true; panel.removeAttribute('data-open'); stopCountdown(); }
    }
  });

  document.addEventListener('languagechange', function () {
    renderLabels();
    updateAutoSelects();
    refreshSearchLabels();
    var panel = document.getElementById('infoPanel');
    if (panel && !panel.hidden) {
      var open = panel.getAttribute('data-open');
      panel.hidden = true;
      panel.removeAttribute('data-open');
      if (open) openPanel(open);
    }
  });

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', renderLabels);
  else renderLabels();

  var NAV_LABELS = {
    en: { sections: 'Sections', language: 'Language', home: 'Home', apps: 'Apps', blog: 'Blog', about: 'About', contact: 'Contact', privacy: 'Privacy', publisher: 'Publisher', support: 'Support', search: 'Search articles…' },
    fr: { sections: 'Sections', language: 'Langue', home: 'Accueil', apps: 'Applications', blog: 'Blog', about: 'À propos', contact: 'Contact', privacy: 'Confidentialité', publisher: 'Éditeur', support: 'Support', search: 'Rechercher un article…' },
    ar: { sections: 'الأقسام', language: 'اللغة', home: 'الرئيسية', apps: 'التطبيقات', blog: 'المدونة', about: 'من نحن', contact: 'اتصل بنا', privacy: 'الخصوصية', publisher: 'الناشر', support: 'الدعم', search: 'ابحث في المقالات…' }
  };

  function updateAutoSelects() {
    var map = NAV_LABELS[lang()] || NAV_LABELS.en;
    var sections = document.querySelector('#navSections[data-auto]');
    if (sections) {
      if (sections.options[0]) sections.options[0].textContent = map.sections;
      Array.prototype.forEach.call(sections.options, function (opt) {
        var key = opt.getAttribute('data-nav-label');
        if (key && map[key]) opt.textContent = map[key];
      });
    }
    var langSelect = document.querySelector('#navLang[data-auto]');
    if (langSelect) langSelect.value = lang();
    var search = document.querySelector('.nav-search input');
    if (search) search.placeholder = map.search;
  }

  function enhanceHeader() {
    if (/admin\.html$/.test(location.pathname) || document.getElementById('editorShell')) return;
    var nav = document.querySelector('.header .nav');
    if (!nav) return;

    ['.nav-links', '.lang-switch', '.mobile-menu-btn'].forEach(function (selector) {
      var el = nav.querySelector(selector);
      if (el) el.style.display = 'none';
    });

    var map = NAV_LABELS[lang()] || NAV_LABELS.en;

    if (!document.getElementById('navSections')) {
      var sections = document.createElement('select');
      sections.id = 'navSections';
      sections.className = 'nav-select-input';
      sections.setAttribute('data-auto', '1');
      sections.setAttribute('aria-label', map.sections);
      var items = [
        ['home', ROOT + 'index.html'], ['apps', ROOT + 'apps/index.html'], ['blog', ROOT + 'blog/index.html'],
        ['about', ROOT + 'about.html'], ['contact', ROOT + 'contact.html'], ['privacy', ROOT + 'privacy.html'],
        ['publisher', ROOT + 'publisher.html'], ['support', ROOT + 'support.html']
      ];
      sections.innerHTML = '<option value="">' + esc(map.sections) + '</option>' + items.map(function (item) {
        return '<option value="' + item[1] + '" data-nav-label="' + item[0] + '">' + esc(map[item[0]]) + '</option>';
      }).join('');
      sections.addEventListener('change', function () { if (this.value) location.href = this.value; });

      var langSelect = document.createElement('select');
      langSelect.id = 'navLang';
      langSelect.className = 'nav-select-input';
      langSelect.setAttribute('data-auto', '1');
      langSelect.setAttribute('aria-label', map.language);
      langSelect.innerHTML = '<option value="ar">العربية</option><option value="fr">Français</option><option value="en">English</option>';
      langSelect.value = lang();
      langSelect.addEventListener('change', function () { if (typeof setLang === 'function') setLang(this.value); });

      var wrap = document.createElement('div');
      wrap.className = 'nav-selects';
      wrap.appendChild(sections);
      wrap.appendChild(langSelect);
      nav.appendChild(wrap);
    }

    if (!nav.querySelector('.nav-search')) {
      var form = document.createElement('form');
      form.className = 'nav-search';
      form.innerHTML = '<input type="search" placeholder="' + esc(map.search) + '" aria-label="' + esc(map.search) + '">' +
        '<button type="submit" aria-label="Search">🔍</button>';
      form.addEventListener('submit', function (e) {
        e.preventDefault();
        var query = form.querySelector('input').value.trim();
        location.href = ROOT + 'blog/index.html' + (query ? '?q=' + encodeURIComponent(query) : '');
      });
      nav.insertBefore(form, nav.querySelector('.nav-selects') || null);
    }

    if (!document.querySelector('.info-strip')) {
      var strip = document.createElement('div');
      strip.className = 'info-strip info-strip--inline';
      strip.innerHTML = '<div class="info-strip-inner">' + ['mostread', 'archive', 'prayer', 'currency', 'gold', 'matches', 'gym'].map(function (key) {
        return '<button type="button" class="info-btn" data-info-btn="' + key + '"></button>';
      }).join('') + '</div>';
      var brand = nav.querySelector('.nav-brand');
      if (brand && brand.nextSibling) nav.insertBefore(strip, brand.nextSibling);
      else nav.insertBefore(strip, nav.firstChild);
    }

    if (!document.getElementById('infoPanel')) {
      var panel = document.createElement('div');
      panel.id = 'infoPanel';
      panel.className = 'info-panel';
      panel.hidden = true;
      var header = nav.closest('.header') || document.querySelector('.header');
      (header || document.body).appendChild(panel);
    }

    var brandEl = nav.querySelector('.nav-brand');
    if (brandEl && !nav.querySelector('.nav-start')) {
      var start = document.createElement('div');
      start.className = 'nav-start';
      nav.insertBefore(start, brandEl);
      start.appendChild(brandEl);
    }
    var searchEl = nav.querySelector('.nav-search');
    if (searchEl) searchEl.classList.add('nav-search--icon');

    renderLabels();
  }

  enhanceHeader();

  var SEARCH_LABELS = {
    en: { placeholder: 'Search…', keywords: 'Most searched', close: 'Close', noResults: 'No article matches.' },
    fr: { placeholder: 'Rechercher…', keywords: 'Les plus recherchés', close: 'Fermer', noResults: 'Aucun article ne correspond.' },
    ar: { placeholder: 'ابحث…', keywords: 'أكثر الكلمات انتشاراً', close: 'إغلاق', noResults: 'لا يوجد مقال مطابق.' }
  };
  var searchPosts = [];

  function searchMap() {
    return SEARCH_LABELS[lang()] || SEARCH_LABELS.en;
  }

  function keywordsFrom(posts) {
    var counts = {};
    var stop = { the: 1, and: 1, for: 1, with: 1, that: 1, this: 1, how: 1, what: 1, why: 1, you: 1, your: 1, from: 1, are: 1, les: 1, des: 1, pour: 1, dans: 1, une: 1, avec: 1, est: 1, sur: 1, pas: 1, plus: 1, في: 1, من: 1, على: 1, إلى: 1, عن: 1, هذا: 1, هذه: 1, كيف: 1, ما: 1, لا: 1 };
    posts.filter(function (p) { return p.lang === lang() && p.status !== 'draft'; }).forEach(function (p) {
      if (p.categoryLabel) counts[p.categoryLabel] = (counts[p.categoryLabel] || 0) + 2;
      String(p.title || '').split(/\s+/).forEach(function (word) {
        var clean = word.replace(/[^\p{L}\p{N}-]/gu, '').toLowerCase();
        if (clean.length < 4 || stop[clean]) return;
        counts[clean] = (counts[clean] || 0) + 1;
      });
    });
    return Object.keys(counts).sort(function (a, b) { return counts[b] - counts[a]; }).slice(0, 14);
  }

  function renderKeywords(posts) {
    var el = document.getElementById('searchKeywords');
    if (!el) return;
    el.innerHTML = keywordsFrom(posts).map(function (keyword) {
      return '<button type="button" class="chip" data-keyword="' + esc(keyword) + '">' + esc(keyword) + '</button>';
    }).join('');
  }

  function renderSuggestions(posts, query) {
    var el = document.getElementById('searchSuggestions');
    if (!el) return;
    var q = String(query || '').trim().toLowerCase();
    if (!q) { el.innerHTML = ''; return; }
    var matches = posts.filter(function (p) {
      return p.status !== 'draft' && (String(p.title) + ' ' + String(p.excerpt || '')).toLowerCase().indexOf(q) !== -1;
    }).slice(0, 8);
    if (!matches.length) {
      el.innerHTML = '<p class="search-empty">' + esc(searchMap().noResults) + '</p>';
      return;
    }
    el.innerHTML = matches.map(function (p) {
      var url = ROOT + 'blog/' + (p.static ? String(p.slug) + '.html' : 'post.html?slug=' + encodeURIComponent(p.slug));
      return '<a class="search-suggestion" href="' + esc(url) + '"><span>' + esc(p.title) + '</span><small>' + esc(p.categoryLabel || p.category || '') + '</small></a>';
    }).join('');
  }

  function openSearch() {
    var overlay = document.getElementById('searchOverlay');
    if (!overlay) return;
    overlay.hidden = false;
    document.body.classList.add('search-open');
    var input = document.getElementById('searchOverlayInput');
    var headerInput = document.querySelector('.nav-search input');
    if (input) {
      input.value = headerInput ? headerInput.value : '';
      input.focus();
    }
    loadBlog().then(function (posts) {
      searchPosts = posts;
      renderKeywords(posts);
      renderSuggestions(posts, input ? input.value : '');
    });
  }

  function closeSearch() {
    var overlay = document.getElementById('searchOverlay');
    if (overlay) overlay.hidden = true;
    document.body.classList.remove('search-open');
  }

  function refreshSearchLabels() {
    var overlay = document.getElementById('searchOverlay');
    if (!overlay) return;
    var map = searchMap();
    var input = document.getElementById('searchOverlayInput');
    if (input) { input.placeholder = map.placeholder; input.setAttribute('aria-label', map.placeholder); }
    var title = overlay.querySelector('.search-keywords-title');
    if (title) title.textContent = map.keywords;
    var close = overlay.querySelector('.search-close');
    if (close) close.setAttribute('aria-label', map.close);
    if (!overlay.hidden && searchPosts.length) {
      renderKeywords(searchPosts);
      renderSuggestions(searchPosts, input ? input.value : '');
    }
  }

  function initSearch() {
    if (document.getElementById('searchOverlay')) return;
    var map = searchMap();
    var overlay = document.createElement('div');
    overlay.id = 'searchOverlay';
    overlay.className = 'search-overlay';
    overlay.hidden = true;
    overlay.innerHTML =
      '<button type="button" class="search-close" aria-label="' + esc(map.close) + '">✕</button>' +
      '<div class="search-panel">' +
        '<form class="search-form" id="searchOverlayForm" role="search">' +
          '<input type="search" id="searchOverlayInput" placeholder="' + esc(map.placeholder) + '" autocomplete="off" aria-label="' + esc(map.placeholder) + '">' +
          '<button type="submit" class="search-submit" aria-label="Search">🔍</button>' +
        '</form>' +
        '<h3 class="search-keywords-title">' + esc(map.keywords) + '</h3>' +
        '<div class="chip-row" id="searchKeywords"></div>' +
        '<div class="search-suggestions" id="searchSuggestions"></div>' +
      '</div>';
    document.body.appendChild(overlay);

    document.getElementById('searchOverlayForm').addEventListener('submit', function (e) {
      e.preventDefault();
      var q = document.getElementById('searchOverlayInput').value.trim();
      location.href = ROOT + 'blog/index.html' + (q ? '?q=' + encodeURIComponent(q) : '');
    });
    document.getElementById('searchOverlayInput').addEventListener('input', function () {
      renderSuggestions(searchPosts, this.value);
    });
    document.getElementById('searchKeywords').addEventListener('click', function (e) {
      var chip = e.target.closest('[data-keyword]');
      if (chip) location.href = ROOT + 'blog/index.html?q=' + encodeURIComponent(chip.getAttribute('data-keyword'));
    });
  }

  document.addEventListener('click', function (e) {
    if (e.target.closest('.nav-search button')) {
      e.preventDefault();
      openSearch();
      return;
    }
    if (e.target.closest('.search-close')) { closeSearch(); return; }
    var overlay = document.getElementById('searchOverlay');
    if (overlay && !overlay.hidden && e.target === overlay) closeSearch();
  });
  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape') closeSearch();
  });

  initSearch();

  window.VantelyoHeader = { prayerTimes: prayerTimes };
})();
