/**
 * Vantelyo prayer times
 * ---------------------
 * Prayer time calculation (Casablanca timezone) for the Moroccan cities,
 * the current Moroccan time and the countdown to the next prayer.
 * Exposes window.VantelyoPrayer.
 */
(function () {
  'use strict';

  var TZ = 'Africa/Casablanca';
  var CITIES = [
    { id: 'casablanca', lat: 33.5731, lng: -7.5898, ar: 'الدار البيضاء', fr: 'Casablanca', en: 'Casablanca' },
    { id: 'rabat', lat: 34.0209, lng: -6.8416, ar: 'الرباط', fr: 'Rabat', en: 'Rabat' },
    { id: 'marrakech', lat: 31.6295, lng: -7.9811, ar: 'مراكش', fr: 'Marrakech', en: 'Marrakech' },
    { id: 'fes', lat: 34.0331, lng: -5.0003, ar: 'فاس', fr: 'Fès', en: 'Fez' },
    { id: 'tanger', lat: 35.7595, lng: -5.8340, ar: 'طنجة', fr: 'Tanger', en: 'Tangier' },
    { id: 'agadir', lat: 30.4278, lng: -9.5981, ar: 'أكادير', fr: 'Agadir', en: 'Agadir' },
    { id: 'oujda', lat: 34.6814, lng: -1.9086, ar: 'وجدة', fr: 'Oujda', en: 'Oujda' },
    { id: 'laayoune', lat: 27.1253, lng: -13.1625, ar: 'العيون', fr: 'Laâyoune', en: 'Laayoune' }
  ];
  var PRAYER_KEYS = ['fajr', 'sunrise', 'dhuhr', 'asr', 'maghrib', 'isha'];

  function city(id) {
    for (var i = 0; i < CITIES.length; i += 1) if (CITIES[i].id === id) return CITIES[i];
    return CITIES[0];
  }

  function savedCity() {
    try { return city(localStorage.getItem('vantelyo-city') || 'casablanca'); } catch (e) { return CITIES[0]; }
  }

  function saveCity(id) {
    try { localStorage.setItem('vantelyo-city', id); } catch (e) {}
  }

  function tzOffsetHours(date) {
    var parts = new Intl.DateTimeFormat('en-US', {
      timeZone: TZ, hour12: false, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit'
    }).formatToParts(date).reduce(function (acc, p) { if (p.type !== 'literal') acc[p.type] = p.value; return acc; }, {});
    var asUTC = Date.UTC(Number(parts.year), Number(parts.month) - 1, Number(parts.day), Number(parts.hour) % 24, Number(parts.minute));
    return (asUTC - date.getTime()) / 3600000;
  }

  function nowParts() {
    var parts = new Intl.DateTimeFormat('en-US', {
      timeZone: TZ, hour12: false, hour: '2-digit', minute: '2-digit', second: '2-digit'
    }).formatToParts(new Date()).reduce(function (acc, p) { if (p.type !== 'literal') acc[p.type] = p.value; return acc; }, {});
    return { h: Number(parts.hour) % 24, m: Number(parts.minute), s: Number(parts.second) };
  }

  function times(now, lat, lng) {
    var date = now || new Date();
    var la = (lat == null ? CITIES[0].lat : lat) * Math.PI / 180;
    var lo = lng == null ? CITIES[0].lng : lng;
    var start = Date.UTC(date.getFullYear(), 0, 0);
    var current = Date.UTC(date.getFullYear(), date.getMonth(), date.getDate());
    var dayOfYear = Math.floor((current - start) / 86400000);
    var decl = -23.44 * Math.cos((2 * Math.PI / 365) * (dayOfYear + 10));
    var B = (2 * Math.PI / 365) * (dayOfYear - 81);
    var eqTime = 9.87 * Math.sin(2 * B) - 7.53 * Math.cos(B) - 1.5 * Math.sin(B);
    var noonUTC = 12 - lo / 15 - eqTime / 60;
    var decR = decl * Math.PI / 180;

    function hourAngle(altitude) {
      var cosH = (Math.sin(altitude * Math.PI / 180) - Math.sin(la) * Math.sin(decR)) / (Math.cos(la) * Math.cos(decR));
      if (cosH > 1 || cosH < -1) return NaN;
      return Math.acos(cosH) * 180 / Math.PI / 15;
    }

    var sunriseH = hourAngle(-0.833);
    var fajrH = hourAngle(-18);
    var ishaH = hourAngle(-17);
    var asrAlt = Math.atan(1 / (1 + Math.tan(Math.abs(la - decR)))) * 180 / Math.PI;
    var asrH = hourAngle(asrAlt);
    var offset = tzOffsetHours(date);

    function minutes(hoursUTC) {
      if (isNaN(hoursUTC)) return NaN;
      var local = ((hoursUTC + offset) % 24 + 24) % 24;
      return Math.round(local * 60);
    }

    function label(mins) {
      if (isNaN(mins)) return '--:--';
      var h = Math.floor(mins / 60) % 24;
      var m = mins % 60;
      return String(h).padStart(2, '0') + ':' + String(m).padStart(2, '0');
    }

    var raw = {
      fajr: minutes(noonUTC - fajrH),
      sunrise: minutes(noonUTC - sunriseH),
      dhuhr: minutes(noonUTC + 0.05),
      asr: minutes(noonUTC + asrH),
      maghrib: minutes(noonUTC + sunriseH),
      isha: minutes(noonUTC + ishaH)
    };

    return PRAYER_KEYS.map(function (key) {
      return { key: key, minutes: raw[key], time: label(raw[key]) };
    });
  }

  function next(now, lat, lng) {
    var list = times(now, lat, lng).filter(function (p) { return p.key !== 'sunrise' && !isNaN(p.minutes); });
    var current = nowParts();
    var nowMin = current.h * 60 + current.m + current.s / 60;
    for (var i = 0; i < list.length; i += 1) {
      if (list[i].minutes > nowMin) return { key: list[i].key, time: list[i].time, minutes: list[i].minutes, diff: list[i].minutes - nowMin };
    }
    var first = list[0];
    return { key: first.key, time: first.time, minutes: first.minutes, diff: 1440 - nowMin + first.minutes };
  }

  window.VantelyoPrayer = { cities: CITIES, city: city, savedCity: savedCity, saveCity: saveCity, times: times, next: next, nowParts: nowParts, tz: TZ };
})();
