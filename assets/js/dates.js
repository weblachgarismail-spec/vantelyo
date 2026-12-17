/**
 * Vantelyo dates
 * ---------------
 * Gregorian + Hijri (Umm al-Qura) dates in Morocco time, and the next
 * Islamic event. Fills:
 *   [data-gregorian-date]  -> short Gregorian date
 *   [data-hijri-date]      -> Hijri date
 *   [data-dates-widget]    -> full widget (today + next event + note)
 * Re-renders on the "languagechange" event fired by i18n.js.
 */
(function () {
  'use strict';

  var TZ = 'Africa/Casablanca';
  var LOCALES = { en: 'en-US', fr: 'fr-FR', ar: 'ar-MA' };

  var EVENTS = [
    { m: 1, d: 1, en: 'Islamic New Year', fr: "Nouvel an islamique", ar: 'رأس السنة الهجرية' },
    { m: 1, d: 10, en: 'Ashura', fr: 'Achoura', ar: 'عاشوراء' },
    { m: 3, d: 12, en: "Mawlid (Prophet's birthday)", fr: 'Mawlid (naissance du Prophète)', ar: 'المولد النبوي' },
    { m: 7, d: 27, en: 'Isra and Mi’raj', fr: 'Isra et Mi’raj', ar: 'الإسراء والمعراج' },
    { m: 9, d: 1, en: 'Ramadan begins', fr: 'Début du Ramadan', ar: 'بداية رمضان' },
    { m: 9, d: 27, en: 'Laylat al-Qadr (likely)', fr: 'Laylat al-Qadr (probable)', ar: 'ليلة القدر (مرجحة)' },
    { m: 10, d: 1, en: 'Eid al-Fitr', fr: 'Aïd al-Fitr', ar: 'عيد الفطر' },
    { m: 12, d: 9, en: 'Arafat Day', fr: 'Jour d’Arafat', ar: 'يوم عرفة' },
    { m: 12, d: 10, en: 'Eid al-Adha', fr: 'Aïd al-Adha', ar: 'عيد الأضحى' }
  ];

  var LABELS = {
    en: { today: 'Today', next: 'Next Islamic event', in: 'in', days: 'days', tomorrow: 'tomorrow', now: 'today', note: 'Hijri dates are indicative (Umm al-Qura calendar, Morocco time).' },
    fr: { today: "Aujourd'hui", next: 'Prochain événement islamique', in: 'dans', days: 'jours', tomorrow: 'demain', now: "aujourd'hui", note: 'Dates hégiriennes indicatives (calendrier Oum al-Qoura, heure du Maroc).' },
    ar: { today: 'اليوم', next: 'المناسبة الإسلامية القادمة', in: 'بعد', days: 'يوما', tomorrow: 'غدا', now: 'اليوم', note: 'التواريخ الهجرية تقريبية (تقويم أم القرى، بتوقيت المغرب).' }
  };

  function lang() {
    try {
      if (typeof getLang === 'function') return getLang();
    } catch (e) {}
    return 'en';
  }

  function hijriParts(date) {
    var parts = new Intl.DateTimeFormat('en-u-ca-islamic-umalqura', {
      timeZone: TZ, year: 'numeric', month: 'numeric', day: 'numeric'
    }).formatToParts(date);
    var out = {};
    for (var i = 0; i < parts.length; i += 1) {
      if (parts[i].type !== 'literal') out[parts[i].type] = parts[i].value;
    }
    return { day: parseInt(out.day, 10), month: parseInt(out.month, 10), year: parseInt(out.year, 10) };
  }

  function fmtGregorian(date, l) {
    return new Intl.DateTimeFormat(LOCALES[l] || LOCALES.en, {
      timeZone: TZ, weekday: 'long', day: 'numeric', month: 'long', year: 'numeric'
    }).format(date);
  }

  function fmtHijri(date, l) {
    var locale = (LOCALES[l] || LOCALES.en) + '-u-ca-islamic-umalqura';
    return new Intl.DateTimeFormat(locale, {
      timeZone: TZ, day: 'numeric', month: 'long', year: 'numeric'
    }).format(date);
  }

  function nextEvent(now) {
    var today = hijriParts(now);
    var ranked = EVENTS.map(function (event) {
      var delta = (event.m - today.month) * 30 + (event.d - today.day);
      if (delta < 0) delta += 354;
      return { event: event, delta: delta };
    }).sort(function (a, b) { return a.delta - b.delta; });

    for (var k = 0; k < ranked.length; k += 1) {
      var event = ranked[k].event;
      var cursor = new Date(now.getTime());
      for (var days = 0; days <= 400; days += 1) {
        var h = hijriParts(cursor);
        if (h.month === event.m && h.day === event.d) {
          return { event: event, date: new Date(cursor.getTime()), days: days };
        }
        cursor.setDate(cursor.getDate() + 1);
      }
    }
    return null;
  }

  function widgetHtml(now, l) {
    var labels = LABELS[l] || LABELS.en;
    var next = nextEvent(now);
    var nextHtml = '';
    if (next) {
      var name = next.event[l] || next.event.en;
      var dateText = new Intl.DateTimeFormat(LOCALES[l] || LOCALES.en, {
        timeZone: TZ, day: 'numeric', month: 'long', year: 'numeric'
      }).format(next.date);
      var relative = next.days === 0 ? labels.now : next.days === 1 ? labels.tomorrow : labels.in + ' ' + next.days + ' ' + labels.days;
      nextHtml =
        '<div class="dates-next">' +
          '<span class="dates-next-label">' + labels.next + '</span>' +
          '<strong>' + name + '</strong>' +
          '<span>' + relative + ' · ' + dateText + '</span>' +
        '</div>';
    }
    return '<div class="dates-widget">' +
      '<div class="dates-today">' +
        '<span class="dates-kicker">' + labels.today + '</span>' +
        '<div class="dates-greg">' + fmtGregorian(now, l) + '</div>' +
        '<div class="dates-hijri">' + fmtHijri(now, l) + '</div>' +
      '</div>' +
      nextHtml +
      '<div class="dates-note">' + labels.note + '</div>' +
    '</div>';
  }

  function render() {
    var now = new Date();
    var l = lang();
    var nodes = document.querySelectorAll('[data-gregorian-date]');
    for (var i = 0; i < nodes.length; i += 1) nodes[i].textContent = fmtGregorian(now, l);
    nodes = document.querySelectorAll('[data-hijri-date]');
    for (var j = 0; j < nodes.length; j += 1) nodes[j].textContent = fmtHijri(now, l);
    nodes = document.querySelectorAll('[data-dates-widget]');
    for (var k = 0; k < nodes.length; k += 1) nodes[k].innerHTML = widgetHtml(now, l);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', render);
  } else {
    render();
  }
  document.addEventListener('languagechange', render);

  window.VantelyoDates = { render: render, nextEvent: nextEvent, hijri: fmtHijri };
})();
