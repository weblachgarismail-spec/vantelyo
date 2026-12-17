/**
 * Vantelyo header widgets (home page)
 * -----------------------------------
 * Masrawy-style info strip: most read, archive, prayer times (Casablanca),
 * currency rates and gold price. Everything is client-side and degrades
 * gracefully when a network source is unavailable.
 */
(function () {
  'use strict';

  var TZ = 'Africa/Casablanca';
  var LAT = 33.5731;
  var LNG = -7.5898;

  var LABELS = {
    en: {
      mostread: 'Most read', archive: 'Archive', prayer: 'Prayer times', currency: 'Currency rates', gold: 'Gold price',
      unavailable: 'Unavailable right now.', loading: 'Loading…', indicative: 'Indicative times for Casablanca, Morocco.',
      fajr: 'Fajr', sunrise: 'Sunrise', dhuhr: 'Dhuhr', asr: 'Asr', maghrib: 'Maghrib', isha: 'Isha',
      perGram: 'per gram', ounce: 'ounce', articles: 'articles', source: 'Sources: open.er-api.com, gold-api.com', today: 'Today'
    },
    fr: {
      mostread: 'Les plus lus', archive: 'Archives', prayer: 'Heures de prière', currency: 'Taux de change', gold: "Prix de l'or",
      unavailable: 'Indisponible pour le moment.', loading: 'Chargement…', indicative: 'Horaires indicatifs pour Casablanca, Maroc.',
      fajr: 'Fajr', sunrise: 'Lever', dhuhr: 'Dohr', asr: 'Asr', maghrib: 'Maghrib', isha: 'Icha',
      perGram: 'le gramme', ounce: 'once', articles: 'articles', source: 'Sources : open.er-api.com, gold-api.com', today: "Aujourd'hui"
    },
    ar: {
      mostread: 'الأكثر قراءة', archive: 'الأرشيف', prayer: 'مواقيت الصلاة', currency: 'أسعار العملات', gold: 'أسعار الذهب',
      unavailable: 'غير متاح حاليا.', loading: 'جاري التحميل…', indicative: 'مواقيت تقريبية لمدينة الدار البيضاء، المغرب.',
      fajr: 'الفجر', sunrise: 'الشروق', dhuhr: 'الظهر', asr: 'العصر', maghrib: 'المغرب', isha: 'العشاء',
      perGram: 'للغرام', ounce: 'أونصة', articles: 'مقالات', source: 'المصادر: open.er-api.com، gold-api.com', today: 'اليوم'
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
      blogPromise = fetch('_data/blog.json?v=' + Date.now(), { cache: 'no-store' })
        .then(function (r) { return r.ok ? r.json() : { posts: [] }; })
        .then(function (d) { return (d.posts || []).filter(function (p) { return p.status !== 'draft'; }); })
        .catch(function () { return []; });
    }
    return blogPromise;
  }

  // ---------------------------------------------------------------- prayer times
  function tzOffsetHours(date) {
    var parts = new Intl.DateTimeFormat('en-US', {
      timeZone: TZ, hour12: false, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit'
    }).formatToParts(date).reduce(function (acc, p) { if (p.type !== 'literal') acc[p.type] = p.value; return acc; }, {});
    var asUTC = Date.UTC(Number(parts.year), Number(parts.month) - 1, Number(parts.day), Number(parts.hour) % 24, Number(parts.minute));
    return (asUTC - date.getTime()) / 3600000;
  }

  function prayerTimes(now) {
    var d = new Date(now.getTime());
    var start = Date.UTC(d.getFullYear(), 0, 0);
    var current = Date.UTC(d.getFullYear(), d.getMonth(), d.getDate());
    var dayOfYear = Math.floor((current - start) / 86400000);
    var decl = -23.44 * Math.cos((2 * Math.PI / 365) * (dayOfYear + 10));
    var B = (2 * Math.PI / 365) * (dayOfYear - 81);
    var eqTime = 9.87 * Math.sin(2 * B) - 7.53 * Math.cos(B) - 1.5 * Math.sin(B);
    var noonUTC = 12 - LNG / 15 - eqTime / 60;
    var latR = LAT * Math.PI / 180;
    var decR = decl * Math.PI / 180;

    function hourAngle(altitude) {
      var cosH = (Math.sin(altitude * Math.PI / 180) - Math.sin(latR) * Math.sin(decR)) / (Math.cos(latR) * Math.cos(decR));
      if (cosH > 1 || cosH < -1) return NaN;
      return Math.acos(cosH) * 180 / Math.PI / 15;
    }

    var sunriseH = hourAngle(-0.833);
    var fajrH = hourAngle(-18);
    var ishaH = hourAngle(-17);
    var asrAlt = Math.atan(1 / (1 + Math.tan(Math.abs(latR - decR)))) * 180 / Math.PI;
    var asrH = hourAngle(asrAlt);
    var offset = tzOffsetHours(now);

    function fmt(hoursUTC) {
      if (isNaN(hoursUTC)) return '--:--';
      var total = Math.round(((hoursUTC + offset) % 24 + 24) % 24 * 60);
      var h = Math.floor(total / 60) % 24;
      var m = total % 60;
      return String(h).padStart(2, '0') + ':' + String(m).padStart(2, '0');
    }

    return [
      { key: 'fajr', time: fmt(noonUTC - fajrH) },
      { key: 'sunrise', time: fmt(noonUTC - sunriseH) },
      { key: 'dhuhr', time: fmt(noonUTC + 0.05) },
      { key: 'asr', time: fmt(noonUTC + asrH) },
      { key: 'maghrib', time: fmt(noonUTC + sunriseH) },
      { key: 'isha', time: fmt(noonUTC + ishaH) }
    ];
  }

  // ---------------------------------------------------------------- panels
  function prayerHtml() {
    var L = labels();
    var rows = prayerTimes(new Date()).map(function (p) {
      return '<div class="info-row"><span>' + esc(L[p.key] || p.key) + '</span><strong>' + esc(p.time) + '</strong></div>';
    }).join('');
    return '<h3 class="info-title">' + esc(L.prayer) + ' · ' + esc(L.today) + '</h3><div class="info-grid">' + rows + '</div>' +
      '<p class="info-note">' + esc(L.indicative) + '</p>';
  }

  function currencyHtml() {
    var L = labels();
    return new Promise(function (resolve) {
      fetch('https://open.er-api.com/v6/latest/MAD')
        .then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); })
        .then(function (data) {
          var rates = data.rates || {};
          var pairs = [['USD', 'US dollar'], ['EUR', 'Euro'], ['GBP', 'British pound'], ['SAR', 'Saudi riyal']];
          var rows = pairs.filter(function (p) { return rates[p[0]]; }).map(function (p) {
            var value = 1 / rates[p[0]];
            return '<div class="info-row"><span>1 ' + p[0] + ' · ' + esc(p[1]) + '</span><strong>' + value.toFixed(2) + ' MAD</strong></div>';
          }).join('');
          resolve('<h3 class="info-title">' + esc(L.currency) + '</h3><div class="info-grid">' + rows + '</div><p class="info-note">' + esc(L.source) + '</p>');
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
            var rows = '<div class="info-row"><span>' + esc(L.ounce) + '</span><strong>$' + ounce.toFixed(2) + '</strong></div>' +
              '<div class="info-row"><span>' + esc(L.perGram) + '</span><strong>$' + gramUsd.toFixed(2) + (gramMad ? ' · ' + gramMad.toFixed(0) + ' MAD' : '') + '</strong></div>';
            resolve('<h3 class="info-title">' + esc(L.gold) + '</h3><div class="info-grid">' + rows + '</div><p class="info-note">' + esc(L.source) + '</p>');
          });
        })
        .catch(function () {
          resolve('<h3 class="info-title">' + esc(L.gold) + '</h3><p class="info-note">' + esc(L.unavailable) + '</p>');
        });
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
      return '<h3 class="info-title">' + esc(L.mostread) + '</h3><ol class="info-list">' + list + '</ol>';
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
      return '<h3 class="info-title">' + esc(L.archive) + '</h3><ul class="info-list">' + list + '</ul>';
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

  function openPanel(name) {
    var panel = document.getElementById('infoPanel');
    if (!panel) return;
    var active = panel.getAttribute('data-open') === name;
    if (active) {
      panel.hidden = true;
      panel.removeAttribute('data-open');
      return;
    }
    panel.hidden = false;
    panel.setAttribute('data-open', name);
    panel.innerHTML = '<div class="container"><div class="info-panel-inner" data-panel-body>' + esc(labels().loading) + '</div></div>';
    var body = panel.querySelector('[data-panel-body]');
    var result = name === 'prayer' ? prayerHtml()
      : name === 'currency' ? currencyHtml()
      : name === 'gold' ? goldHtml()
      : name === 'mostread' ? mostReadHtml()
      : name === 'archive' ? archiveHtml()
      : '';
    Promise.resolve(result).then(function (html) { body.innerHTML = html; });
  }

  document.addEventListener('click', function (e) {
    var btn = e.target.closest('[data-info-btn]');
    if (btn) {
      openPanel(btn.getAttribute('data-info-btn'));
      return;
    }
    if (!e.target.closest('#infoPanel')) {
      var panel = document.getElementById('infoPanel');
      if (panel && !panel.hidden) { panel.hidden = true; panel.removeAttribute('data-open'); }
    }
  });

  document.addEventListener('languagechange', function () {
    renderLabels();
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

  window.VantelyoHeader = { prayerTimes: prayerTimes };
})();
