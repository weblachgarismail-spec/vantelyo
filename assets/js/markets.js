/**
 * Vantelyo markets
 * ----------------
 * Shared helpers for the currency and gold pages:
 * - a daily price history kept in localStorage (one point per day)
 * - a tiny inline SVG sparkline
 * - price alerts with browser notifications
 * Exposes window.VantelyoMarkets.
 */
(function () {
  'use strict';

  var HISTORY_KEY = 'vantelyo-market-history';
  var ALERTS_KEY = 'vantelyo-market-alerts';
  var MAX_POINTS = 60;

  function read(key, fallback) {
    try { return JSON.parse(localStorage.getItem(key) || 'null') || fallback; } catch (e) { return fallback; }
  }

  function write(key, value) {
    try { localStorage.setItem(key, JSON.stringify(value)); } catch (e) {}
  }

  function today() {
    return new Date().toISOString().slice(0, 10);
  }

  function record(series, value) {
    if (!isFinite(value) || value <= 0) return;
    var all = read(HISTORY_KEY, {});
    var points = all[series] || [];
    var day = today();
    if (points.length && points[points.length - 1].d === day) {
      points[points.length - 1].v = value;
    } else {
      points.push({ d: day, v: value });
    }
    all[series] = points.slice(-MAX_POINTS);
    write(HISTORY_KEY, all);
  }

  function history(series) {
    return (read(HISTORY_KEY, {})[series] || []).map(function (point) { return point.v; });
  }

  function sparkline(values, width, height) {
    if (!values || values.length < 2) return '';
    var w = width || 80;
    var h = height || 22;
    var pad = 2;
    var min = Math.min.apply(null, values);
    var max = Math.max.apply(null, values);
    var range = max - min || 1;
    var step = (w - pad * 2) / (values.length - 1);
    var points = values.map(function (value, index) {
      var x = pad + index * step;
      var y = h - pad - ((value - min) / range) * (h - pad * 2);
      return x.toFixed(1) + ',' + y.toFixed(1);
    }).join(' ');
    return '<svg class="sparkline" width="' + w + '" height="' + h + '" viewBox="0 0 ' + w + ' ' + h + '" aria-hidden="true">' +
      '<polyline points="' + points + '" fill="none" stroke="currentColor" stroke-width="1.5"/></svg>';
  }

  function alerts() {
    return read(ALERTS_KEY, []);
  }

  function saveAlerts(list) {
    write(ALERTS_KEY, list);
  }

  function addAlert(alert) {
    var list = alerts();
    alert.id = Date.now();
    alert.triggeredAt = null;
    list.push(alert);
    saveAlerts(list);
    return list;
  }

  function removeAlert(id) {
    saveAlerts(alerts().filter(function (a) { return a.id !== id; }));
  }

  function checkAlerts(values) {
    var list = alerts();
    var hits = [];
    list.forEach(function (alert) {
      var value = Number(values[alert.code]);
      if (!value) return;
      var crossed = alert.dir === 'above' ? value >= alert.threshold : value <= alert.threshold;
      if (crossed && !alert.triggeredAt) {
        alert.triggeredAt = new Date().toISOString();
        hits.push(alert);
      }
    });
    saveAlerts(list);
    return hits;
  }

  function notify(alert) {
    var text = alert.code + ' ' + (alert.dir === 'above' ? '≥' : '≤') + ' ' + alert.threshold + ' MAD';
    if ('Notification' in window && Notification.permission === 'granted') {
      try { new Notification('تنبيه سعر', { body: text }); } catch (e) {}
    }
    return text;
  }

  window.VantelyoMarkets = {
    record: record,
    history: history,
    sparkline: sparkline,
    alerts: alerts,
    addAlert: addAlert,
    removeAlert: removeAlert,
    checkAlerts: checkAlerts,
    notify: notify
  };
})();
