(function () {
  var GA_MEASUREMENT_ID = '__GA_MEASUREMENT_ID__';
  var GA_OPT_OUT_KEY = 'oer_ga_opt_out_v1';
  var ID_PATTERN = /^G-[A-Z0-9]+$/i;

  if (!ID_PATTERN.test(GA_MEASUREMENT_ID)) {
    return;
  }

  var host = (window.location.hostname || '').toLowerCase();
  if (host === 'localhost' || host === '127.0.0.1' || host === '[::1]') {
    return;
  }

  function readOptOutCookie() {
    if (!document.cookie) return null;
    try {
      var prefix = GA_OPT_OUT_KEY + '=';
      var parts = document.cookie.split(';');
      for (var i = 0; i < parts.length; i += 1) {
        var trimmed = parts[i].trim();
        if (trimmed.indexOf(prefix) === 0) {
          var value = decodeURIComponent(trimmed.slice(prefix.length));
          if (value === '1' || value === '0') return value;
        }
      }
    } catch (_err) {
      // Ignore cookie access errors in restricted environments
    }
    return null;
  }

  function isOptedOut() {
    var cookieVal = readOptOutCookie();
    if (cookieVal === '1') return true;
    if (cookieVal === '0') return false;
    try {
      return window.localStorage.getItem(GA_OPT_OUT_KEY) === '1';
    } catch (_err) {
      return false;
    }
  }

  if (isOptedOut()) {
    window['ga-disable-' + GA_MEASUREMENT_ID.toUpperCase()] = true;
    return;
  }

  var measurementId = GA_MEASUREMENT_ID.toUpperCase();
  var isMlsascp = host === 'mlsascp.prof' || host.slice(-13) === '.mlsascp.prof';

  window.dataLayer = window.dataLayer || [];
  function gtag() {
    window.dataLayer.push(arguments);
  }
  window.gtag = gtag;

  gtag('consent', 'default', {
    ad_storage: 'denied',
    ad_user_data: 'denied',
    ad_personalization: 'denied',
    analytics_storage: 'granted',
  });
  gtag('js', new Date());
  gtag('config', measurementId, {
    send_page_view: false,
    allow_google_signals: false,
    allow_ad_personalization_signals: false,
    cookie_domain: isMlsascp ? 'mlsascp.prof' : 'auto',
    cookie_flags: 'SameSite=Lax;Secure',
  });

  var script = document.createElement('script');
  script.async = true;
  script.src = 'https://www.googletagmanager.com/gtag/js?id=' + encodeURIComponent(measurementId);
  script.setAttribute('data-oer-ga', 'true');
  document.head.appendChild(script);

  gtag('event', 'page_view', {
    app_mode: 'landing',
    page_path: '/',
    page_title: document.title,
  });

  document.addEventListener('DOMContentLoaded', function () {
    var learnerCard = document.querySelector('.portal-card--learner');
    if (learnerCard) {
      learnerCard.addEventListener('click', function () {
        if (isOptedOut()) return;
        gtag('event', 'landing_portal_click', {
          target_app: 'learner',
          app_mode: 'landing',
        });
      });
    }

    var educatorCard = document.querySelector('.portal-card--educator');
    if (educatorCard) {
      educatorCard.addEventListener('click', function () {
        if (isOptedOut()) return;
        gtag('event', 'landing_portal_click', {
          target_app: 'educator',
          app_mode: 'landing',
        });
      });
    }
  });
})();
