/* =========================================
   Vantelyo — Main Script
   ========================================= */
document.addEventListener('DOMContentLoaded', () => {
  // Mobile menu toggle
  const btn = document.querySelector('.mobile-menu-btn');
  const links = document.querySelector('.nav-links');
  if (btn && links) {
    btn.addEventListener('click', () => {
      links.classList.toggle('active');
      const expanded = btn.getAttribute('aria-expanded') === 'true';
      btn.setAttribute('aria-expanded', !expanded);
    });
  }

  // Initialize i18n (restores the saved language)
  if (typeof initI18n === 'function') {
    initI18n();
  }

  // Smooth scroll for same-page anchor links
  document.querySelectorAll('a[href^="#"]').forEach(anchor => {
    anchor.addEventListener('click', function (e) {
      const href = this.getAttribute('href');
      if (!href || href === '#') return;
      const target = document.querySelector(href);
      if (target) {
        e.preventDefault();
        target.scrollIntoView({ behavior: 'smooth' });
      }
    });
  });

  // Close mobile menu when clicking a link
  document.querySelectorAll('.nav-links a').forEach(link => {
    link.addEventListener('click', () => {
      const navLinks = document.querySelector('.nav-links');
      if (navLinks) navLinks.classList.remove('active');
    });
  });
});

// Graceful image fallback: never show a broken-image icon.
(function () {
  const placeholder =
    'data:image/svg+xml;charset=UTF-8,' +
    encodeURIComponent(
      '<svg xmlns="http://www.w3.org/2000/svg" width="900" height="600" viewBox="0 0 900 600">' +
        '<rect width="900" height="600" fill="#E8EDE4"/>' +
        '<g fill="none" stroke="#2D5A27" stroke-width="8" stroke-linecap="round" stroke-linejoin="round" opacity="0.5">' +
          '<rect x="330" y="210" width="240" height="180" rx="14"/>' +
          '<circle cx="395" cy="270" r="22"/>' +
          '<path d="M350 380l70-70 55 55 35-35 60 50"/>' +
        '</g>' +
      '</svg>'
    );

  document.addEventListener(
    'error',
    function (event) {
      const el = event.target;
      if (!el || el.tagName !== 'IMG') return;
      if (el.getAttribute('data-fallback-applied') === '1') return;
      el.setAttribute('data-fallback-applied', '1');
      el.src = placeholder;
    },
    true
  );
})();

/* =========================================
   Article enhancements (Phase A)
   ========================================= */
(function () {
  'use strict';

  function isArticlePage() {
    return !!document.querySelector('.article-body');
  }

  if (!isArticlePage()) return;

  function escapeHtml(value) {
    return String(value == null ? '' : value)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  // ---------- A2: Reading progress bar ----------
  var progressBar = document.createElement('div');
  progressBar.className = 'reading-progress';
  progressBar.setAttribute('aria-hidden', 'true');
  progressBar.innerHTML = '<div class="reading-progress__fill"></div>';
  document.body.appendChild(progressBar);
  var progressFill = progressBar.querySelector('.reading-progress__fill');

  // ---------- A3: Back to top button ----------
  var backToTop = document.createElement('button');
  backToTop.className = 'back-to-top';
  backToTop.setAttribute('aria-label', 'Back to top');
  backToTop.setAttribute('type', 'button');
  backToTop.innerHTML = '↑';
  document.body.appendChild(backToTop);
  backToTop.addEventListener('click', function () {
    window.scrollTo({ top: 0, behavior: 'smooth' });
  });

  // ---------- A1: Table of contents ----------
  var articleBody = document.querySelector('.article-body');
  var headings = articleBody ? Array.prototype.slice.call(articleBody.querySelectorAll('h2, h3')) : [];
  var tocContainer = null;
  var tocToggle = null;
  var tocList = null;

  function buildToc() {
    if (headings.length < 3) return;

    headings.forEach(function (h, idx) {
      if (!h.id) h.id = 'section-' + (idx + 1);
    });

    var articleWrap = document.querySelector('.article-wrap');
    if (!articleWrap) return;

    // Wrap article content in a layout with TOC column
    var articleColumn = document.createElement('div');
    articleColumn.className = 'article-column';
    while (articleWrap.firstChild) {
      articleColumn.appendChild(articleWrap.firstChild);
    }
    var tocColumn = document.createElement('div');
    tocColumn.className = 'toc-column';
    tocContainer = document.createElement('nav');
    tocContainer.className = 'toc';
    tocContainer.setAttribute('aria-label', 'Table of contents');
    tocContainer.innerHTML = '<div class="toc-title">On this page</div><ul></ul>';
    tocList = tocContainer.querySelector('ul');
    tocColumn.appendChild(tocContainer);

    tocToggle = document.createElement('button');
    tocToggle.className = 'toc-toggle';
    tocToggle.setAttribute('type', 'button');
    tocToggle.innerHTML = '<span class="toc-arrow">▸</span> Table of contents';
    tocColumn.insertBefore(tocToggle, tocContainer);

    var layout = document.createElement('div');
    layout.className = 'article-layout';
    layout.appendChild(tocColumn);
    layout.appendChild(articleColumn);
    articleWrap.appendChild(layout);

    headings.forEach(function (h) {
      var li = document.createElement('li');
      if (h.tagName === 'H3') li.className = 'toc-h3';
      var a = document.createElement('a');
      a.href = '#' + h.id;
      a.textContent = h.textContent;
      a.addEventListener('click', function (e) {
        e.preventDefault();
        h.scrollIntoView({ behavior: 'smooth', block: 'start' });
        history.replaceState(null, '', '#' + h.id);
      });
      li.appendChild(a);
      tocList.appendChild(li);
    });

    // Toggle on mobile
    tocToggle.addEventListener('click', function () {
      tocToggle.classList.toggle('is-open');
      tocContainer.classList.toggle('is-collapsed');
    });

    // Active section highlight via IntersectionObserver
    if ('IntersectionObserver' in window) {
      var tocLinks = tocList.querySelectorAll('a');
      var observer = new IntersectionObserver(function (entries) {
        entries.forEach(function (entry) {
          if (entry.isIntersecting) {
            tocLinks.forEach(function (l) { l.classList.remove('is-active'); });
            var active = tocList.querySelector('a[href="#' + entry.target.id + '"]');
            if (active) active.classList.add('is-active');
          }
        });
      }, { rootMargin: '-20% 0px -70% 0px', threshold: 0 });
      headings.forEach(function (h) { observer.observe(h); });
    }
  }

  buildToc();

  // ---------- A2 + A3 scroll handlers ----------
  function updateProgress() {
    var doc = document.documentElement;
    var scrollTop = window.scrollY || doc.scrollTop;
    var scrollHeight = doc.scrollHeight - doc.clientHeight;
    var pct = scrollHeight > 0 ? (scrollTop / scrollHeight) * 100 : 0;
    progressFill.style.width = Math.min(100, Math.max(0, pct)) + '%';

    if (scrollTop > 400) {
      backToTop.classList.add('is-visible');
    } else {
      backToTop.classList.remove('is-visible');
    }
  }
  window.addEventListener('scroll', updateProgress, { passive: true });
  updateProgress();

  // ---------- A4: Share buttons ----------
  (function addShareBar() {
    var header = document.querySelector('.article-header');
    if (!header) return;
    var title = (document.querySelector('h1') || {}).textContent || document.title;
    var url = window.location.href.split('#')[0];
    var encodedUrl = encodeURIComponent(url);
    var encodedTitle = encodeURIComponent(title);

    var bar = document.createElement('div');
    bar.className = 'share-bar';
    bar.innerHTML =
      '<span class="share-bar-label">Share</span>' +
      '<button type="button" class="share-btn share-btn--copy" data-action="copy" title="Copy link">' +
        '<svg viewBox="0 0 24 24"><path d="M16 1H4c-1.1 0-2 .9-2 2v14h2V3h12V1zm3 4H8c-1.1 0-2 .9-2 2v14c0 1.1.9 2 2 2h11c1.1 0 2-.9 2-2V7c0-1.1-.9-2-2-2zm0 16H8V7h11v14z"/></svg>' +
        'Copy link' +
      '</button>' +
      '<a class="share-btn" href="https://twitter.com/intent/tweet?url=' + encodedUrl + '&text=' + encodedTitle + '" target="_blank" rel="noopener noreferrer" title="Share on X">' +
        '<svg viewBox="0 0 24 24"><path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231 5.45-6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z"/></svg>' +
        'X' +
      '</a>' +
      '<a class="share-btn" href="https://www.linkedin.com/sharing/share-offsite/?url=' + encodedUrl + '" target="_blank" rel="noopener noreferrer" title="Share on LinkedIn">' +
        '<svg viewBox="0 0 24 24"><path d="M20.447 20.452h-3.554v-5.569c0-1.328-.027-3.037-1.852-3.037-1.853 0-2.136 1.445-2.136 2.939v5.667H9.351V9h3.414v1.561h.046c.477-.9 1.637-1.85 3.37-1.85 3.601 0 4.267 2.37 4.267 5.455v6.286zM5.337 7.433c-1.144 0-2.063-.926-2.063-2.065 0-1.138.92-2.063 2.063-2.063 1.14 0 2.064.925 2.064 2.063 0 1.139-.925 2.065-2.064 2.065zm1.782 13.019H3.555V9h3.564v11.452zM22.225 0H1.771C.792 0 0 .774 0 1.729v20.542C0 23.227.792 24 1.771 24h20.451C23.2 24 24 23.227 24 22.271V1.729C24 .774 23.2 0 22.222 0h.003z"/></svg>' +
        'LinkedIn' +
      '</a>' +
      '<a class="share-btn" href="https://wa.me/?text=' + encodedTitle + '%20' + encodedUrl + '" target="_blank" rel="noopener noreferrer" title="Share on WhatsApp">' +
        '<svg viewBox="0 0 24 24"><path d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347m-5.421 7.403h-.004a9.87 9.87 0 01-5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.86 9.86 0 01-1.51-5.26c.001-5.45 4.436-9.884 9.888-9.884 2.64 0 5.122 1.03 6.988 2.898a9.825 9.825 0 012.893 6.994c-.003 5.45-4.437 9.884-9.885 9.884m8.413-18.297A11.815 11.815 0 0012.05 0C5.495 0 .16 5.335.157 11.892c0 2.096.547 4.142 1.588 5.945L.057 24l6.305-1.654a11.882 11.882 0 005.683 1.448h.005c6.554 0 11.89-5.335 11.893-11.893a11.821 11.821 0 00-3.48-8.413z"/></svg>' +
        'WhatsApp' +
      '</a>' +
      '<a class="share-btn" href="mailto:?subject=' + encodedTitle + '&body=' + encodedUrl + '" title="Share by email">' +
        '<svg viewBox="0 0 24 24"><path d="M20 4H4c-1.1 0-2 .9-2 2v12c0 1.1.9 2 2 2h16c1.1 0 2-.9 2-2V6c0-1.1-.9-2-2-2zm0 4l-8 5-8-5V6l8 5 8-5v2z"/></svg>' +
        'Email' +
      '</a>';

    var copyBtn = bar.querySelector('.share-btn--copy');
    if (copyBtn) {
      copyBtn.addEventListener('click', function () {
        var text = url;
        if (navigator.clipboard && navigator.clipboard.writeText) {
          navigator.clipboard.writeText(text).then(function () {
            copyBtn.classList.add('is-copied');
            copyBtn.lastChild.textContent = 'Copied!';
            setTimeout(function () {
              copyBtn.classList.remove('is-copied');
              copyBtn.lastChild.textContent = 'Copy link';
            }, 2000);
          });
        } else {
          // Fallback for older browsers
          var ta = document.createElement('textarea');
          ta.value = text;
          ta.style.position = 'fixed';
          ta.style.opacity = '0';
          document.body.appendChild(ta);
          ta.select();
          try { document.execCommand('copy'); } catch (e) {}
          document.body.removeChild(ta);
          copyBtn.classList.add('is-copied');
          copyBtn.lastChild.textContent = 'Copied!';
          setTimeout(function () {
            copyBtn.classList.remove('is-copied');
            copyBtn.lastChild.textContent = 'Copy link';
          }, 2000);
        }
      });
    }

    // Insert share bar after article header
    var publisherBox = document.querySelector('.publisher-box');
    if (publisherBox && publisherBox.parentNode) {
      publisherBox.parentNode.insertBefore(bar, publisherBox);
    } else if (articleBody && articleBody.parentNode) {
      articleBody.parentNode.insertBefore(bar, articleBody.nextSibling);
    }
  })();

  // ---------- A5: Related articles ----------
  (function addRelatedArticles() {
    var articleBody = document.querySelector('.article-body');
    if (!articleBody) return;

    // Determine current article slug from URL
    var slug = decodeURIComponent(window.location.pathname).split('/').pop().replace('.html', '');
    if (!slug) return;

    fetch('../_data/blog.json?v=' + Date.now(), { cache: 'no-store' })
      .then(function (response) {
        if (!response.ok) throw new Error('HTTP ' + response.status);
        return response.json();
      })
      .then(function (data) {
        var posts = Array.isArray(data.posts) ? data.posts : [];
        var current = posts.filter(function (p) { return p.slug === slug; })[0];
            if (!current) return;

        var related = posts
          .filter(function (p) {
            return p.slug !== slug && p.lang === (current.lang || 'en') && p.category === current.category;
          })
          .slice(0, 4);

        if (related.length === 0) {
          // Fallback: same language, different category
          related = posts
            .filter(function (p) { return p.slug !== slug && p.lang === (current.lang || 'en'); })
            .slice(0, 4);
        }

        if (related.length === 0) return;

        var section = document.createElement('section');
        section.className = 'related-articles';
        var title = document.createElement('h2');
        title.className = 'related-title';
        title.textContent = (current.lang === 'fr' ? 'Articles connexes' : current.lang === 'ar' ? 'مقالات ذات صلة' : 'Related articles');
        section.appendChild(title);

        var grid = document.createElement('div');
        grid.className = 'related-grid';

        related.forEach(function (post) {
          var url = post.static
            ? post.slug + '.html'
            : 'post.html?slug=' + encodeURIComponent(post.slug);
          var card = document.createElement('a');
          card.className = 'related-card';
          card.href = url;
          card.innerHTML =
            '<img src="' + escapeHtml(post.image || '') + '" alt="' + escapeHtml(post.title) + '" loading="lazy">' +
            '<div class="related-card-body">' +
              '<div class="related-card-title">' + escapeHtml(post.title) + '</div>' +
              '<div class="related-card-meta">' + escapeHtml(post.readTime || '') + '</div>' +
            '</div>';
          grid.appendChild(card);
        });

        section.appendChild(grid);

        var publisherBox = document.querySelector('.publisher-box');
        if (publisherBox && publisherBox.parentNode) {
          publisherBox.parentNode.insertBefore(section, publisherBox);
        } else if (articleBody && articleBody.parentNode) {
          articleBody.parentNode.appendChild(section);
        } else {
        }
      })
      .catch(function (error) {
        console.error('Unable to load related articles:', error);
      });
  })();

  // ---------- A6: Print-friendly CSS is in style.css ----------

  // ---------- A7: Updated badge ----------
  (function addUpdatedBadge() {
    var meta = document.querySelector('.article-meta');
    if (!meta) return;
    var ld = document.querySelector('script[type="application/ld+json"]');
    if (!ld) return;
    var data;
    try { data = JSON.parse(ld.textContent); } catch (e) { return; }
    var published = data.datePublished;
    var modified = data.dateModified;
    if (published && modified && modified !== published) {
      var badge = document.createElement('span');
      badge.className = 'updated-badge';
      badge.textContent = (getLang() === 'fr' ? 'Mis à jour le ' : getLang() === 'ar' ? 'تم التحديث' : 'Updated') + ' ' + new Date(modified).toLocaleDateString(getLang() === 'fr' ? 'fr-FR' : getLang() === 'ar' ? 'ar' : 'en-US', { year: 'numeric', month: 'short', day: 'numeric' });
      meta.appendChild(badge);
    }
  })();
})();

/* Track article views for the home most-read widget (local to this device). */
(function () {
  'use strict';
  if (!document.querySelector('.article-body')) return;
  var slug = '';
  try {
    var params = new URLSearchParams(window.location.search);
    slug = params.get('slug') || '';
    if (!slug) slug = decodeURIComponent(window.location.pathname).split('/').pop().replace(/\.html$/, '');
  } catch (e) { return; }
  if (!slug) return;
  try {
    var views = JSON.parse(localStorage.getItem('vantelyo-views') || '{}');
    views[slug] = (views[slug] || 0) + 1;
    localStorage.setItem('vantelyo-views', JSON.stringify(views));
  } catch (e) {}
})();

/* Load the shared header widgets (dates, prayer times, info strip, nav selects) on every public page. */
(function () {
  'use strict';
  if (/admin\.html$/.test(window.location.pathname) || document.getElementById('editorShell')) return;
  var mainScript = document.querySelector('script[src*="main.js"]');
  if (!mainScript) return;
  var base = mainScript.getAttribute('src').replace(/main\.js(\?.*)?$/, '');
  ['dates.js?v=1', 'prayer.js?v=1', 'header-widgets.js?v=10'].forEach(function (name) {
    if (document.querySelector('script[src*="' + name.split('?')[0] + '"]')) return;
    var script = document.createElement('script');
    script.src = base + name;
    script.defer = true;
    document.head.appendChild(script);
  });
})();
