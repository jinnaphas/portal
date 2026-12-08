/* =========================================================================
 *  Precise Portal — app.js
 *  เนื้อหาทั้งหมดมาจากฐานข้อมูล (Supabase) และแก้ไขได้ที่หน้า admin.html
 * ========================================================================= */
(function () {
  'use strict';

  /* ---------------------------------------------------------------------
   *  Config & helpers
   * ------------------------------------------------------------------- */
  var DEFAULTS = {
    orgName: 'Precise',
    title: 'Precise Portal',
    brandTagline: '',
    logo: 'assets/img/precise-logo.png',
    mark: 'assets/img/precise-mark.png',
    heroTitle: 'ทุกเรื่องสำคัญขององค์กร',
    heroAccent: 'รวมไว้ในที่เดียว',
    tagline: '',
    journey: null,
    footerNote: ''
  };
  var CONFIG = Object.assign({}, DEFAULTS);

  var Store = window.PortalStore;
  var COLORS = ['orange', 'green', 'blue'];
  var FAV_KEY = 'precise-portal:favorites:v2';
  var OLD_FAV_KEY = 'precise-portal:favorites';
  var ITEM_TEMPLATES = Store.ITEM_TEMPLATES;

  var I = function (name, opts) { return window.PortalIcons.svg(name, opts); };
  var esc = function (s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  };
  var fmt = function (n) { return Number(n || 0).toLocaleString('th-TH'); };
  var norm = function (s) { return String(s || '').normalize('NFC').toLowerCase().replace(/\s+/g, ' ').trim(); };
  var asList = function (v) { return Array.isArray(v) ? v : (v ? [v] : []); };
  var tagsOf = function (t) { return asList(t).join(',').split(',').map(function (x) { return x.trim(); }).filter(Boolean); };
  var colorOr = function (c, fb) { return COLORS.indexOf(c) > -1 ? c : fb; };

  /* ---------------------------------------------------------------------
   *  Data model
   * ------------------------------------------------------------------- */
  var STATUS = 'loading', LOAD_ERROR = null;
  var PAGES = new Map();   // id -> node (เฉพาะหน้าที่เข้าถึงได้จากหน้าหลัก)
  var ROOTS = [];
  var HOME = null;         // หน้าพิเศษ id = 'home' → Block แสดงบนหน้าแรก
  var ITEMS = new Map();   // item id -> { item, node, block }
  var INDEX = [];
  var UNLOCK = {};         // lock-root id -> รหัสที่ใส่ถูก (เก็บในหน่วยความจำเท่านั้น)

  function build(data) {
    CONFIG = Object.assign({}, DEFAULTS, data.settings || {});
    PAGES = new Map(); ROOTS = []; HOME = null;

    var all = new Map();
    data.pages.forEach(function (p) { all.set(p.id, Object.assign({}, p, { children: [], blocks: [], parent: null })); });
    all.forEach(function (n) {
      if (n.id === 'home') { HOME = n; return; }
      if (!n.parent_id) { ROOTS.push(n); return; }
      var parent = all.get(n.parent_id);
      if (parent && parent.id !== 'home') { parent.children.push(n); n.parent = parent; }
    });
    var byOrder = function (a, b) { return (a.sort_order - b.sort_order) || String(a.title).localeCompare(String(b.title), 'th'); };
    ROOTS.sort(byOrder);
    all.forEach(function (n) { n.children.sort(byOrder); });

    data.blocks.forEach(function (b) {
      var n = all.get(b.page_id);
      if (n) n.blocks.push(b);
    });
    all.forEach(function (n) { n._loaded = !lockRoot(n); });

    (function walk(list, parent, i0) {
      list.forEach(function (n, i) {
        n.depth = parent ? parent.depth + 1 : 0;
        n.path = parent ? parent.path + '/' + n.id : n.id;
        n.color = colorOr(n.color, parent ? parent.color : COLORS[(i0 + i) % 3]);
        PAGES.set(n.id, n);
        walk(n.children, n, 0);
      });
    })(ROOTS, null, 0);
    if (HOME) { HOME.color = colorOr(HOME.color, 'blue'); HOME._loaded = true; }

    recount();
  }

  function lockRoot(n) {
    while (n) { if (n.is_protected) return n; n = n.parent; }
    return null;
  }
  function isLocked(n) { var r = lockRoot(n); return !!r && !UNLOCK[r.id]; }

  function itemsOf(n) {
    var out = [];
    n.blocks.forEach(function (b) {
      if (ITEM_TEMPLATES.indexOf(b.template) === -1) return;
      asList(b.items).forEach(function (it) { if (it && it.title) out.push({ item: it, block: b }); });
    });
    return out;
  }

  function recount() {
    ITEMS = new Map(); INDEX = [];
    (function count(list) {
      list.forEach(function (n) {
        count(n.children);
        n._own = n._loaded ? itemsOf(n).length : 0;
        n._links = n._own + n.children.reduce(function (s, c) { return s + c._links; }, 0);
        n._subs = n.children.length + n.children.reduce(function (s, c) { return s + c._subs; }, 0);
      });
    })(ROOTS);

    var register = function (n) {
      if (!n._loaded) return;
      itemsOf(n).forEach(function (x) {
        var it = x.item;
        if (!it.id) it.id = n.id + ':' + x.block.id + ':' + norm(it.title);
        ITEMS.set(String(it.id), { item: it, node: n, block: x.block });
      });
    };
    if (HOME) register(HOME);
    (function index(list) {
      list.forEach(function (n) {
        INDEX.push({
          type: 'category', node: n, title: n.title, icon: n.icon || 'folder', color: n.color, depth: n.depth,
          pathLabel: n.parent ? pathLabel(n.parent) : (n.subtitle || 'หมวดหมู่หลัก'),
          hay: norm([n.title, n.subtitle, n.description, asList(n.keywords).join(' ')].join(' '))
        });
        register(n);
        index(n.children);
      });
    })(ROOTS);
    ITEMS.forEach(function (x, key) {
      var it = x.item;
      INDEX.push({
        type: 'link', key: key, node: x.node, item: it, title: it.title, icon: itemIcon(it),
        color: colorOr(it.color, x.node.color), depth: (x.node.depth || 0) + 1,
        pathLabel: x.node === HOME ? 'หน้าแรก' : pathLabel(x.node),
        hay: norm([it.title, it.description, tagsOf(it.tag).join(' '), x.block.title, x.node.title, x.node.subtitle,
          it.file ? it.file.name : ''].join(' '))
      });
    });
    migrateFavorites();
  }

  function trail(n) { var t = []; while (n) { t.unshift(n); n = n.parent; } return t; }
  function pathLabel(n) { return n ? trail(n).map(function (x) { return x.title; }).join(' › ') : ''; }
  function isAncestor(a, n) { while (n) { if (n === a) return true; n = n.parent; } return false; }

  function search(tokens) {
    var q = tokens.join(' ');
    return INDEX.map(function (e) {
      for (var i = 0; i < tokens.length; i++) if (e.hay.indexOf(tokens[i]) === -1) return null;
      var t = norm(e.title), score = 0;
      if (t === q) score += 100;
      if (t.indexOf(q) === 0) score += 40;
      if (t.indexOf(q) > -1) score += 20;
      tokens.forEach(function (tk) { if (t.indexOf(tk) > -1) score += 5; });
      if (e.type === 'category') score += 3;
      score -= e.depth * 0.5;
      return { e: e, s: score };
    }).filter(Boolean).sort(function (a, b) { return b.s - a.s; }).map(function (x) { return x.e; });
  }

  function highlight(text, tokens) {
    var raw = String(text || ''), low = raw.toLowerCase();
    if (!tokens.length || low.length !== raw.length) return esc(raw);
    var marks = new Array(raw.length);
    tokens.forEach(function (t) {
      var i = low.indexOf(t);
      while (t && i > -1) { for (var k = i; k < i + t.length; k++) marks[k] = true; i = low.indexOf(t, i + t.length); }
    });
    var out = '', open = false;
    for (var i = 0; i < raw.length; i++) {
      if (marks[i] && !open) { out += '<mark>'; open = true; }
      if (!marks[i] && open) { out += '</mark>'; open = false; }
      out += esc(raw[i]);
    }
    return open ? out + '</mark>' : out;
  }

  /* ---------------------------------------------------------------------
   *  Links & files
   * ------------------------------------------------------------------- */
  function target(url, newTab) {
    url = String(url || '').trim();
    if (!url || url === '#' || !/^(https?:|mailto:|tel:|#\/)/i.test(url)) return { href: '#', kind: 'placeholder' };
    if (url.indexOf('#/') === 0) return { href: url, kind: 'internal' };
    return { href: url, kind: 'external', newTab: newTab !== false };
  }
  function itemTarget(it) {
    if (it.file && it.file.path) return { href: Store.fileUrl(it.file.path), kind: 'file', newTab: true };
    return target(it.url, it.newTab);
  }
  function aAttrs(t) {
    var s = 'href="' + esc(t.href) + '"';
    if ((t.kind === 'external' || t.kind === 'file') && t.newTab) s += ' target="_blank" rel="noopener noreferrer"';
    if (t.kind === 'placeholder') s += ' data-placeholder="1"';
    return s;
  }
  function itemKind(it) {
    if (it.file && it.file.path) return Store.fileKind(it.file.name || it.file.path, it.file.type);
    var k = Store.fileKind(it.url);
    return k === 'link' ? 'link' : k;
  }
  function itemIcon(it) {
    if (it.icon) return it.icon;
    var k = itemKind(it);
    if (k === 'img') return 'image';
    if (k === 'link') return 'link';
    return 'file-text';
  }
  function tagClass(tag) {
    var t = norm(tag);
    if (/ใหม่|new|hot/.test(t)) return 'hot';
    if (/dashboard|report|รายงาน|data/.test(t)) return 'data';
    if (/ฟอร์ม|form|แบบฟอร์ม/.test(t)) return 'form';
    if (/จำกัด|lock|private|confidential/.test(t)) return 'lock';
    return '';
  }

  /* ---------------------------------------------------------------------
   *  Favorites (เก็บในเบราว์เซอร์ของผู้ใช้แต่ละคน)
   * ------------------------------------------------------------------- */
  function readJSON(key) {
    try { var v = JSON.parse(localStorage.getItem(key) || '[]'); return Array.isArray(v) ? v : []; }
    catch (e) { return []; }
  }
  var favs = readJSON(FAV_KEY);
  function saveFavs() { try { localStorage.setItem(FAV_KEY, JSON.stringify(favs)); } catch (e) { /* ignore */ } }

  // ย้ายรายการโปรดจากเวอร์ชันก่อน (คีย์เดิม "path::ชื่อลิงก์") มาเป็นรหัสรายการ
  function migrateFavorites() {
    var old;
    try { old = localStorage.getItem(OLD_FAV_KEY); } catch (e) { return; }
    if (!old) return;
    readJSON(OLD_FAV_KEY).forEach(function (k) {
      var parts = String(k).split('::'), pageId = parts[0].split('/').pop(), name = parts.slice(1).join('::');
      ITEMS.forEach(function (x, key) {
        if (x.node.id === pageId && (x.item.title === name || x.item.id === name) && favs.indexOf(key) === -1) favs.push(key);
      });
    });
    saveFavs();
    try { localStorage.removeItem(OLD_FAV_KEY); } catch (e) { /* ignore */ }
  }
  function isFav(key) { return favs.indexOf(key) > -1; }
  function favEntries() { return favs.map(function (k) { return ITEMS.get(k); }).filter(Boolean); }
  function favAttrs(key) {
    var on = isFav(key), label = on ? 'นำออกจากรายการโปรด' : 'เพิ่มในรายการโปรด';
    return 'data-fav="' + esc(key) + '" aria-pressed="' + on + '" aria-label="' + label + '" title="' + label + '"';
  }
  function toggleFav(key, btn) {
    var i = favs.indexOf(key);
    if (i > -1) favs.splice(i, 1); else favs.unshift(key);
    saveFavs();
    var on = isFav(key);
    document.querySelectorAll('[data-fav]').forEach(function (b) {
      if (b.getAttribute('data-fav') !== key) return;
      b.setAttribute('aria-pressed', String(on));
      b.setAttribute('aria-label', on ? 'นำออกจากรายการโปรด' : 'เพิ่มในรายการโปรด');
      b.title = on ? 'นำออกจากรายการโปรด' : 'เพิ่มในรายการโปรด';
    });
    if (btn) { btn.classList.remove('pop'); void btn.offsetWidth; btn.classList.add('pop'); }
    updateFavCount();
    toast(on ? 'เพิ่มในรายการโปรดแล้ว' : 'นำออกจากรายการโปรดแล้ว', 'star');
    var v = route().view;
    if (v === 'home' || v === 'favorites') render({ keepScroll: true });
  }
  function updateFavCount() {
    var n = favEntries().length, el = document.getElementById('fav-count');
    if (!el) return;
    el.textContent = n > 99 ? '99+' : String(n);
    el.hidden = n === 0;
  }

  /* ---------------------------------------------------------------------
   *  Templates: ส่วนหัว / การ์ด / ไทล์
   * ------------------------------------------------------------------- */
  function greeting() {
    var h = new Date().getHours();
    if (h >= 5 && h < 12) return 'สวัสดีตอนเช้า';
    if (h >= 12 && h < 17) return 'สวัสดีตอนบ่าย';
    if (h >= 17 && h < 21) return 'สวัสดีตอนเย็น';
    return 'สวัสดี';
  }
  function thaiDate() {
    try { return new Intl.DateTimeFormat('th-TH', { dateStyle: 'full' }).format(new Date()); }
    catch (e) { return new Date().toLocaleDateString(); }
  }

  function heroHTML() {
    var stats = [
      { n: ROOTS.length, label: 'หมวดหมู่', color: 'orange' },
      { n: ROOTS.reduce(function (s, r) { return s + r._subs; }, 0), label: 'หมวดย่อย', color: 'green' },
      { n: ITEMS.size, label: 'ลิงก์และเอกสาร', color: 'blue' }
    ];
    var j = CONFIG.journey && CONFIG.journey.title ? CONFIG.journey : null;
    return '' +
      '<section class="hero">' +
        '<div class="hero-pattern" aria-hidden="true"></div>' +
        '<div class="container hero-grid' + (j ? '' : ' no-aside') + '">' +
          '<div class="hero-main">' +
            '<p class="eyebrow"><span class="pulse" aria-hidden="true"></span>' + greeting() + ' · ' + esc(thaiDate()) + '</p>' +
            '<h1 class="hero-title" tabindex="-1">' + esc(CONFIG.heroTitle) +
              (CONFIG.heroAccent ? '<br><span class="accent">' + esc(CONFIG.heroAccent) + '</span>' : '') + '</h1>' +
            (CONFIG.tagline ? '<p class="lead">' + esc(CONFIG.tagline) + '</p>' : '') +
            '<button class="hero-search" type="button" data-open-search aria-label="ค้นหาหมวดหมู่ ลิงก์ หรือเอกสาร">' +
              I('search', { size: 22 }) + '<span>ค้นหาหมวดหมู่ ลิงก์ หรือเอกสาร…</span><kbd>/</kbd>' +
            '</button>' +
            '<dl class="hero-stats">' + stats.map(function (s) {
              return '<div data-color="' + s.color + '"><dt>' + s.label + '</dt><dd>' + fmt(s.n) + '</dd></div>';
            }).join('') + '</dl>' +
          '</div>' +
          (j ? journeyHTML(j) : '') +
        '</div>' +
      '</section>';
  }

  function journeyHTML(j) {
    var steps = asList(j.steps).map(function (s, i) {
      var color = colorOr(s.color, COLORS[i % 3]);
      return '<li data-color="' + color + '"><a class="journey-step" ' + aAttrs(target(s.link || '#/')) + '>' +
        '<span class="step-num">' + (i + 1) + '</span>' +
        '<span class="step-body"><strong>' + esc(s.label) + '</strong>' + (s.desc ? '<span>' + esc(s.desc) + '</span>' : '') + '</span>' +
        I('chevron-right', { size: 18 }) + '</a></li>';
    }).join('');
    var goal = j.goal && j.goal.label ? '<a class="journey-goal" ' + aAttrs(target(j.goal.link || '#/')) + '>' +
      '<span class="goal-icon">' + I('sparkles', { size: 20 }) + '</span>' +
      '<span><small>' + esc(j.goal.caption || 'เป้าหมาย') + '</small><strong>' + esc(j.goal.label) + '</strong></span>' +
      I('arrow-right', { size: 18 }) + '</a>' : '';
    return '<aside class="journey" aria-label="' + esc(j.title) + '">' +
      '<div class="journey-head">' +
        (j.kicker ? '<span class="journey-kicker">' + esc(j.kicker) + '</span>' : '') +
        '<h2>' + esc(j.title) + '</h2>' + (j.subtitle ? '<p>' + esc(j.subtitle) + '</p>' : '') +
      '</div>' +
      '<ol class="journey-steps">' + steps + '</ol>' + goal + '</aside>';
  }

  function lockBadge(size) {
    return '<span class="lock-badge" title="ต้องใช้รหัสผ่าน">' + I('lock', { size: size || 15 }) + '<span class="sr-only">ต้องใช้รหัสผ่าน</span></span>';
  }

  function countText(n) {
    if (isLocked(n)) return 'ต้องใช้รหัสผ่าน';
    if (!n._loaded) return n._subs ? fmt(n._subs) + ' หมวดย่อย' : 'กำลังโหลด…';
    var parts = [];
    if (n._subs) parts.push(fmt(n._subs) + ' หมวดย่อย');
    parts.push(fmt(n._links) + ' รายการ');
    return parts.join(' · ');
  }

  function catCardHTML(n, i) {
    var chips = '';
    if (n.children.length) {
      chips = n.children.slice(0, 3).map(function (c) {
        return '<a class="chip" href="#/' + esc(c.path) + '">' + esc(c.title) + '</a>';
      }).join('') + (n.children.length > 3 ? '<span class="chip chip-more">+' + (n.children.length - 3) + '</span>' : '');
    } else if (!isLocked(n)) {
      var its = itemsOf(n);
      chips = its.slice(0, 3).map(function (x) {
        return '<a class="chip" ' + aAttrs(itemTarget(x.item)) + '>' + esc(x.item.title) + '</a>';
      }).join('') + (its.length > 3 ? '<span class="chip chip-more">+' + (its.length - 3) + '</span>' : '');
    }
    return '<article class="cat-card" data-color="' + n.color + '" style="--i:' + i + '">' +
      '<span class="icon-tile">' + I(n.icon || 'folder', { size: 26 }) + '</span>' +
      '<h3 class="cat-title"><a href="#/' + esc(n.path) + '">' + esc(n.title) + '</a>' + (n.is_protected ? lockBadge(16) : '') + '</h3>' +
      (n.subtitle ? '<p class="cat-sub">' + esc(n.subtitle) + '</p>' : '') +
      (n.description ? '<p class="cat-desc">' + esc(n.description) + '</p>' : '') +
      (chips ? '<div class="cat-chips">' + chips + '</div>' : '') +
      '<div class="cat-spacer"></div>' +
      '<div class="cat-foot"><span>' + countText(n) + '</span><span class="arrow-circle" aria-hidden="true">' + I('arrow-right', { size: 18 }) + '</span></div>' +
    '</article>';
  }

  function tileHTML(x, opts) {
    opts = opts || {};
    var it = x.item, n = x.node, t = itemTarget(it), key = String(it.id);
    var desc = opts.showPath ? (n === HOME ? 'หน้าแรก' : pathLabel(n)) : it.description;
    var tags = tagsOf(it.tag);
    var kind = itemKind(it);
    if (t.kind === 'file' || kind !== 'link') tags.push(Store.kindLabel(kind));
    return '<div class="tile" data-color="' + colorOr(it.color, opts.color || n.color) + '">' +
      '<span class="tile-icon">' + I(itemIcon(it), { size: 21 }) + '</span>' +
      '<div class="tile-body">' +
        '<a class="tile-link" ' + aAttrs(t) + '>' + esc(it.title) +
          (t.kind === 'external' || t.kind === 'file' ? I('arrow-up-right', { size: 14 }) : '') + '</a>' +
        (desc ? '<p class="tile-desc">' + esc(desc) + '</p>' : '') +
        (tags.length ? '<div class="tile-meta">' + tags.map(function (g) {
          return '<span class="tag ' + tagClass(g) + '">' + esc(g) + '</span>';
        }).join('') + '</div>' : '') +
      '</div>' +
      '<button class="star-btn" type="button" ' + favAttrs(key) + '>' + I('star', { size: 18 }) + '</button>' +
    '</div>';
  }

  function folderHTML(g) {
    return '<a class="folder" href="#/' + esc(g.path) + '" data-color="' + g.color + '">' +
      '<span class="folder-icon">' + I(g.icon || 'folder', { size: 20 }) + '</span>' +
      '<span class="folder-body"><span class="folder-title">' + esc(g.title) + (g.is_protected ? lockBadge(14) : '') + '</span>' +
      '<span class="folder-meta">' + countText(g) + '</span></span>' +
      I('chevron-right', { size: 18 }) + '</a>';
  }

  function breadcrumbHTML(items) {
    var sep = '<span class="sep" aria-hidden="true">' + I('chevron-right', { size: 14 }) + '</span>';
    return '<nav class="breadcrumb" aria-label="เส้นทาง">' + items.map(function (it, i) {
      if (i === items.length - 1) return '<span aria-current="page">' + esc(it.title) + '</span>';
      return '<a href="' + esc(it.href) + '">' + (it.icon ? I(it.icon, { size: 15 }) : '') + esc(it.title) + '</a>';
    }).join(sep) + '</nav>';
  }

  function pageHeroHTML(o) {
    return '<section class="page-hero" data-color="' + o.color + '">' +
      '<div class="page-hero-art" aria-hidden="true">' + I(o.icon, { size: 260, stroke: 1.1 }) + '</div>' +
      '<div class="container">' +
        breadcrumbHTML(o.crumbs) +
        '<div class="page-title-row">' +
          '<span class="icon-tile lg">' + I(o.icon, { size: 32 }) + '</span>' +
          '<div class="page-title-text">' +
            (o.kicker ? '<p class="page-kicker">' + esc(o.kicker) + '</p>' : '') +
            '<h1 tabindex="-1">' + esc(o.title) + '</h1>' +
            (o.desc ? '<p class="page-desc">' + esc(o.desc) + '</p>' : '') +
            (o.pills ? '<div class="stat-pills">' + o.pills + '</div>' : '') +
          '</div>' +
        '</div>' +
        (o.subnav || '') +
      '</div>' +
    '</section>';
  }

  /* ---------------------------------------------------------------------
   *  Templates: Block (ลิงก์ · เอกสาร · แกลเลอรี · การ์ด · ประกาศ · ข้อความ)
   * ------------------------------------------------------------------- */
  var BLOCK_ICON = { links: 'link', documents: 'file-text', gallery: 'image', cards: 'layout-grid', text: 'type', banner: 'megaphone' };

  function blockHeadHTML(b, count) {
    if (!b.title && !b.subtitle) return '';
    var sub = b.subtitle || (count != null ? fmt(count) + ' รายการ' : '');
    return '<header class="block-head"><span class="icon-tile sm">' + I(b.settings && b.settings.icon || BLOCK_ICON[b.template] || 'folder', { size: 20 }) + '</span>' +
      '<div class="block-head-text">' + (b.title ? '<h2>' + esc(b.title) + '</h2>' : '') + (sub ? '<p>' + esc(sub) + '</p>' : '') + '</div></header>';
  }

  function inline(text) {
    // ตัวหนา **ข้อความ** และลิงก์ https://… (หลัง escape แล้ว)
    return esc(text)
      .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
      .replace(/(https?:\/\/[^\s<]+[^\s<.,;:!?)\]'"])/g, '<a href="$1" target="_blank" rel="noopener noreferrer">$1</a>');
  }
  function proseHTML(text) {
    return String(text || '').replace(/\r/g, '').split(/\n{2,}/).map(function (para) {
      var lines = para.split('\n').filter(function (l) { return l.trim() !== ''; });
      if (!lines.length) return '';
      if (lines.every(function (l) { return /^\s*[-•*]\s+/.test(l); })) {
        return '<ul>' + lines.map(function (l) { return '<li>' + inline(l.replace(/^\s*[-•*]\s+/, '')) + '</li>'; }).join('') + '</ul>';
      }
      return '<p>' + lines.map(inline).join('<br>') + '</p>';
    }).join('');
  }

  function docRowHTML(x) {
    var it = x.item, t = itemTarget(it), kind = itemKind(it), key = String(it.id);
    var meta = tagsOf(it.tag).map(function (g) { return '<span class="tag ' + tagClass(g) + '">' + esc(g) + '</span>'; });
    if (it.file && it.file.size) meta.push('<span>' + esc(Store.fmtSize(it.file.size)) + '</span>');
    var dl = it.file && it.file.path
      ? '<a class="mini-btn icon-only" href="' + esc(Store.fileUrl(it.file.path, it.file.name || it.title)) + '" title="ดาวน์โหลด" aria-label="ดาวน์โหลด ' + esc(it.title) + '">' + I('download', { size: 17 }) + '</a>'
      : '';
    return '<div class="doc-row">' +
      '<span class="doc-type" data-kind="' + kind + '">' + I(kind === 'img' ? 'image' : (kind === 'link' ? 'link' : 'file-text'), { size: 18 }) + Store.kindLabel(kind) + '</span>' +
      '<div class="doc-body"><a class="doc-title" ' + aAttrs(t) + '>' + esc(it.title) + '</a>' +
        (it.description ? '<p class="doc-desc">' + esc(it.description) + '</p>' : '') +
        (meta.length ? '<div class="doc-meta">' + meta.join('') + '</div>' : '') + '</div>' +
      '<div class="doc-actions">' + dl +
        '<button class="mini-btn icon-only star-inline" type="button" ' + favAttrs(key) + '>' + I('star', { size: 17 }) + '</button>' +
      '</div></div>';
  }

  function imageSrc(it) {
    if (it.file && it.file.path) return Store.fileUrl(it.file.path);
    if (it.image && it.image.path) return Store.fileUrl(it.image.path);
    var u = String(it.url || '');
    return /^https?:\/\//i.test(u) ? u : '';
  }

  function blockHTML(b, i, node) {
    var color = colorOr(b.settings && b.settings.color, node.color);
    var its = asList(b.items).filter(function (it) { return it && it.title || (b.template === 'gallery' && it && imageSrc(it)); })
      .map(function (it) { return { item: it, node: node, block: b }; });
    var open = function (cls) { return '<section class="block ' + cls + '" data-color="' + color + '" style="--i:' + i + '" id="b-' + esc(b.id) + '">'; };
    var s = b.settings || {};

    switch (b.template) {
      case 'links':
        if (!its.length) return '';
        return open('block-links') + blockHeadHTML(b, its.length) +
          '<div class="link-grid">' + its.map(function (x) { return tileHTML(x, { color: color }); }).join('') + '</div></section>';
      case 'documents':
        if (!its.length) return '';
        return open('block-documents') + blockHeadHTML(b, its.length) +
          '<div class="doc-list">' + its.map(docRowHTML).join('') + '</div></section>';
      case 'gallery':
        its = its.filter(function (x) { return imageSrc(x.item); });
        if (!its.length) return '';
        return open('block-gallery') + blockHeadHTML(b, its.length) + '<div class="gallery-grid">' + its.map(function (x, k) {
          var it = x.item;
          return '<button type="button" class="g-item" data-lightbox="' + esc(b.id) + '" data-index="' + k + '" aria-label="ขยายรูป ' + esc(it.title || '') + '">' +
            '<img src="' + esc(imageSrc(it)) + '" alt="' + esc(it.title || '') + '" loading="lazy">' +
            (it.title || it.description ? '<span class="g-cap">' + esc(it.title || '') + (it.description ? '<small>' + esc(it.description) + '</small>' : '') + '</span>' : '') +
          '</button>';
        }).join('') + '</div></section>';
      case 'cards':
        if (!its.length) return '';
        return open('block-cards') + blockHeadHTML(b, its.length) + '<div class="card-grid">' + its.map(function (x) {
          var it = x.item, t = itemTarget(it), cover = it.image && it.image.path ? Store.fileUrl(it.image.path) : '';
          var c = colorOr(it.color, color);
          return '<article class="info-card" data-color="' + c + '">' +
            (cover ? '<img src="' + esc(cover) + '" alt="" loading="lazy">' : '<div class="info-card-cover">' + I(itemIcon(it), { size: 40, stroke: 1.5 }) + '</div>') +
            '<div class="info-card-body"><h3><a ' + aAttrs(t) + '>' + esc(it.title) + '</a></h3>' +
              (it.description ? '<p>' + esc(it.description) + '</p>' : '') +
              (t.kind !== 'placeholder' ? '<span class="more">' + (t.kind === 'file' ? 'เปิดไฟล์' : 'ดูรายละเอียด') + I('arrow-right', { size: 15 }) + '</span>' : '') +
            '</div></article>';
        }).join('') + '</div></section>';
      case 'banner':
        if (!b.title && !b.body) return '';
        var img = s.image && s.image.path ? Store.fileUrl(s.image.path) : '';
        var bt = s.buttonFile && s.buttonFile.path ? { href: Store.fileUrl(s.buttonFile.path), kind: 'file', newTab: true } : target(s.buttonUrl);
        return open('block-banner') + '<div class="banner' + (img ? ' has-image' : '') + '"><div>' +
          (s.badge ? '<span class="banner-badge">' + I('megaphone', { size: 14 }) + esc(s.badge) + '</span>' : '') +
          (b.title ? '<h2>' + esc(b.title) + '</h2>' : '') +
          (b.body ? '<p>' + inline(b.body).replace(/\n/g, '<br>') + '</p>' : '') +
          (s.buttonLabel && bt.kind !== 'placeholder' ? '<a class="btn" ' + aAttrs(bt) + '>' + esc(s.buttonLabel) + I('arrow-right', { size: 17 }) + '</a>' : '') +
          '</div>' + (img ? '<img src="' + esc(img) + '" alt="" loading="lazy">' : '') + '</div></section>';
      case 'text':
        if (!b.body && !b.title) return '';
        return open('block-text') + blockHeadHTML(b) + (b.body ? '<div class="prose">' + proseHTML(b.body) + '</div>' : '') + '</section>';
      default:
        return '';
    }
  }

  function blocksHTML(node) {
    var i = 0;
    return node.blocks.map(function (b) { var h = blockHTML(b, i, node); if (h) i++; return h; }).join('');
  }

  /* ---------------------------------------------------------------------
   *  Views
   * ------------------------------------------------------------------- */
  function viewLoading() {
    return {
      title: CONFIG.title,
      html: '<div class="view" aria-busy="true"><div class="loading-hero"><div class="container">' +
        '<div class="skeleton" style="width:260px;height:32px;border-radius:999px"></div>' +
        '<div class="skeleton" style="width:min(560px,90%);height:46px"></div>' +
        '<div class="skeleton" style="width:min(420px,70%);height:46px"></div>' +
        '<div class="skeleton" style="width:min(580px,100%);height:62px;border-radius:18px;margin-top:28px"></div>' +
        '</div></div><div class="container loading-grid">' +
        [0, 1, 2, 3, 4, 5].map(function () { return '<div class="skeleton"></div>'; }).join('') +
        '</div><span class="sr-only" role="status">กำลังโหลดเนื้อหา…</span></div>'
    };
  }

  function viewError() {
    return {
      title: CONFIG.title,
      html: '<div class="view"><div class="container page-single" style="padding-top:64px">' +
        '<div class="empty-state" data-color="orange"><span class="icon-tile">' + I('alert', { size: 26 }) + '</span>' +
        '<h2 tabindex="-1">โหลดเนื้อหาไม่สำเร็จ</h2><p>ตรวจสอบการเชื่อมต่ออินเทอร์เน็ต แล้วลองใหม่อีกครั้ง</p>' +
        '<button class="btn" type="button" data-retry>' + I('refresh', { size: 18 }) + 'ลองใหม่</button></div></div></div>'
    };
  }

  function viewHome() {
    var fl = favEntries();
    var favSection = fl.length ? '' +
      '<section class="section container" aria-labelledby="fav-title">' +
        '<div class="section-head"><div><h2 id="fav-title">' + I('star', { size: 22 }) + 'รายการโปรดของฉัน</h2>' +
          '<p>ลิงก์และเอกสารที่คุณปักหมุดไว้ เข้าถึงได้ทันที</p></div>' +
          (fl.length > 8 ? '<a class="section-link" href="#/favorites">ดูทั้งหมด (' + fmt(fl.length) + ') ' + I('arrow-right', { size: 16 }) + '</a>' : '') +
        '</div>' +
        '<div class="link-grid">' + fl.slice(0, 8).map(function (x) { return tileHTML(x, { showPath: true }); }).join('') + '</div>' +
      '</section>' : '';

    var homeBlocks = HOME ? blocksHTML(HOME) : '';
    var cats = ROOTS.length
      ? '<div class="cat-grid">' + ROOTS.map(catCardHTML).join('') + '</div>'
      : emptyHTML('ยังไม่มีหมวดหมู่', 'ผู้ดูแลระบบสามารถเพิ่มหมวดหมู่ได้ที่หน้า Admin', 'layout-grid');

    return {
      title: CONFIG.title,
      html: '<div class="view view-home">' + heroHTML() +
        (homeBlocks ? '<div class="container home-blocks" data-color="' + HOME.color + '">' + homeBlocks + '</div>' : '') +
        favSection +
        '<section class="section container" aria-labelledby="cats-title">' +
          '<div class="section-head"><div><h2 id="cats-title">หมวดหมู่ทั้งหมด</h2>' +
          '<p>เลือกหมวดหมู่เพื่อดูหมวดย่อย ลิงก์ และเอกสารที่เกี่ยวข้อง</p></div>' +
          '<span class="section-meta">' + fmt(ROOTS.length) + ' หมวดหมู่</span></div>' +
          cats +
        '</section></div>'
    };
  }

  function childSectionHTML(c, i) {
    var locked = isLocked(c) || !c._loaded, its = locked ? [] : itemsOf(c).map(function (x) { return { item: x.item, node: c, block: x.block }; });
    var preview = its.filter(function (x) { return x.block.template === 'links' || x.block.template === 'documents'; });
    var hasF = c.children.length > 0, hasL = preview.length > 0, more = its.length - Math.min(preview.length, 6);
    return '<section class="sub-section" data-color="' + c.color + '" style="--i:' + i + '">' +
      '<header class="sub-head">' +
        '<span class="icon-tile sm">' + I(c.icon || 'folder', { size: 20 }) + '</span>' +
        '<div class="sub-head-text"><h2><a href="#/' + esc(c.path) + '">' + esc(c.title) + '</a>' + (c.is_protected ? lockBadge(15) : '') + '</h2>' +
          '<p>' + (c.subtitle ? esc(c.subtitle) + ' · ' : '') + countText(c) + '</p></div>' +
        '<a class="sub-open" href="#/' + esc(c.path) + '" aria-label="เปิดหมวด ' + esc(c.title) + '"><span class="label">เปิดหมวดนี้</span>' + I('arrow-right', { size: 16 }) + '</a>' +
      '</header>' +
      (c.description ? '<p class="sub-desc">' + esc(c.description) + '</p>' : '') +
      '<div class="sub-content">' +
        (hasF ? (hasL ? '<div class="mini-label">หมวดย่อย</div>' : '') + '<div class="folder-grid">' + c.children.map(folderHTML).join('') + '</div>' : '') +
        (hasL ? (hasF ? '<div class="mini-label">ลิงก์และเอกสาร</div>' : '') + '<div class="link-grid">' + preview.slice(0, 6).map(function (x) { return tileHTML(x); }).join('') + '</div>' : '') +
        (hasL && more > 0 ? '<a class="section-link" href="#/' + esc(c.path) + '" style="align-self:flex-start">ดูทั้งหมดในหมวดนี้ (' + fmt(its.length) + ') ' + I('arrow-right', { size: 16 }) + '</a>' : '') +
        (locked ? '<p class="empty-inline">' + (isLocked(c) ? I('lock', { size: 16 }) + ' หมวดนี้ต้องใช้รหัสผ่าน — กด “เปิดหมวดนี้” เพื่อใส่รหัส' : 'กำลังโหลดเนื้อหา…') + '</p>' : '') +
        (!locked && !hasF && !its.length ? '<p class="empty-inline">ยังไม่มีเนื้อหาในหมวดนี้</p>' : '') +
        (!locked && !hasL && its.length ? '<a class="section-link" href="#/' + esc(c.path) + '" style="align-self:flex-start">ดูเนื้อหา ' + fmt(its.length) + ' รายการ ' + I('arrow-right', { size: 16 }) + '</a>' : '') +
      '</div>' +
    '</section>';
  }

  function lockHTML(node, lock) {
    var inherited = lock !== node;
    return '<div class="lock-wrap"><div class="lock-card" data-color="' + node.color + '">' +
      '<span class="icon-tile">' + I('lock', { size: 26 }) + '</span>' +
      '<h2 tabindex="-1">หน้านี้ต้องใช้รหัสผ่าน</h2>' +
      '<p>' + (inherited ? 'เนื้อหาอยู่ภายใต้หมวด “' + esc(lock.title) + '” ที่จำกัดการเข้าถึง' : 'กรุณาใส่รหัสผ่านเพื่อดูเนื้อหาในหน้านี้') + '</p>' +
      '<form class="lock-form" data-unlock="' + esc(node.id) + '" novalidate>' +
        '<label class="sr-only" for="unlock-pass">รหัสผ่าน</label>' +
        '<div class="field-pass"><input id="unlock-pass" type="password" autocomplete="current-password" placeholder="ใส่รหัสผ่าน" required>' +
          '<button class="pass-toggle" type="button" data-toggle-pass="unlock-pass" aria-label="แสดงรหัสผ่าน">' + I('eye', { size: 18 }) + '</button></div>' +
        '<p class="form-error" id="unlock-error" role="alert" hidden></p>' +
        '<button class="btn" type="submit">' + I('unlock', { size: 18 }) + '<span>เข้าสู่หน้านี้</span></button>' +
      '</form>' +
      '<p style="margin-top:14px;font-size:13px;color:var(--muted)">หากไม่ทราบรหัสผ่าน โปรดติดต่อผู้ดูแลหน้านี้</p>' +
    '</div></div>';
  }

  function viewNode(node) {
    var t = trail(node), root = t[0], lock = lockRoot(node), locked = isLocked(node);
    var crumbs = [{ title: 'หน้าหลัก', href: '#/', icon: 'home' }].concat(t.map(function (x) {
      return { title: x.title, href: '#/' + x.path };
    }));
    var pills = locked
      ? '<span class="stat-pill">' + I('lock', { size: 15 }) + 'ต้องใช้รหัสผ่าน</span>'
      : (node._subs ? '<span class="stat-pill">' + I('folder', { size: 15 }) + '<strong>' + fmt(node._subs) + '</strong> หมวดย่อย</span>' : '') +
        '<span class="stat-pill">' + I('link', { size: 15 }) + '<strong>' + fmt(node._links) + '</strong> รายการ</span>' +
        (lock ? '<span class="stat-pill">' + I('unlock', { size: 15 }) + 'ปลดล็อกแล้ว</span>' : '');

    var subnav = '';
    if (node.children.length || node.parent) {
      subnav = '<nav class="subnav" aria-label="หมวดย่อย">' +
        (node.parent ? '<a class="back" href="#/' + esc(node.parent.path) + '">' + I('arrow-left', { size: 15 }) + esc(node.parent.title) + '</a>' : '') +
        node.children.map(function (c) {
          return '<a href="#/' + esc(c.path) + '">' + esc(c.title) + ' <span>' + (isLocked(c) ? I('lock', { size: 12 }) : c._links) + '</span></a>';
        }).join('') + '</nav>';
    }

    var hero = pageHeroHTML({
      color: node.color, icon: node.icon || root.icon || 'folder', crumbs: crumbs,
      kicker: node.subtitle, title: node.title, desc: node.description, pills: pills, subnav: subnav
    });

    var body;
    if (locked) {
      body = lockHTML(node, lock);
    } else if (!node._loaded) {
      body = '<div class="block"><div class="skeleton" style="height:22px;width:40%;margin-bottom:16px"></div>' +
        '<div class="skeleton" style="height:64px"></div></div><span class="sr-only" role="status">กำลังโหลด…</span>';
    } else {
      body = blocksHTML(node);
      var k = node.blocks.length;
      node.children.forEach(function (c) { body += childSectionHTML(c, k++); });
      if (!body) body = emptyHTML('ยังไม่มีเนื้อหาในหมวดนี้', 'ผู้ดูแลระบบสามารถเพิ่ม Block เนื้อหาได้ที่หน้า Admin', node.icon || 'folder');
    }

    return {
      title: node.title + ' · ' + CONFIG.title,
      html: '<div class="view view-node" data-color="' + node.color + '">' + hero +
        '<div class="container page-body">' +
          '<aside class="side" aria-label="เมนูหมวดหมู่">' + sideHTML(root, node) + '</aside>' +
          '<div class="main-col">' + body + '</div>' +
        '</div></div>'
    };
  }

  function sideHTML(root, current) {
    function tree(n, depth) {
      return n.children.map(function (c) {
        var active = c === current, inPath = !active && isAncestor(c, current);
        var showKids = c.children.length && (depth < 1 || active || inPath);
        return '<li><a href="#/' + esc(c.path) + '" data-color="' + c.color + '" class="' + (active ? 'active' : '') + (inPath ? ' in-path' : '') + '"' +
          (active ? ' aria-current="page"' : '') + '><span class="tree-dot"></span><span class="tree-label">' + esc(c.title) + '</span>' +
          (isLocked(c) ? lockBadge(13) : '<span class="count">' + c._links + '</span>') + '</a>' +
          (showKids ? '<ul>' + tree(c, depth + 1) + '</ul>' : '') + '</li>';
      }).join('');
    }
    var others = ROOTS.filter(function (r) { return r !== root; });
    return '<div class="side-card" data-color="' + root.color + '">' +
        '<a class="side-root' + (root === current ? ' active' : '') + '" href="#/' + esc(root.path) + '"' + (root === current ? ' aria-current="page"' : '') + '>' +
          '<span class="icon-tile">' + I(root.icon || 'folder', { size: 18 }) + '</span>' + esc(root.title) + '</a>' +
        (root.children.length ? '<ul class="tree">' + tree(root, 0) + '</ul>' : '') +
      '</div>' +
      (others.length ? '<div class="side-card side-other"><div class="side-title">หมวดหมู่อื่น</div>' +
        others.map(function (r) {
          return '<a href="#/' + esc(r.path) + '" data-color="' + r.color + '"><span class="dot"></span>' + esc(r.title) + '</a>';
        }).join('') + '</div>' : '');
  }

  function viewFavorites() {
    var fl = favEntries();
    var hero = pageHeroHTML({
      color: 'orange', icon: 'star',
      crumbs: [{ title: 'หน้าหลัก', href: '#/', icon: 'home' }, { title: 'รายการโปรด' }],
      kicker: 'My Favorites', title: 'รายการโปรดของฉัน',
      desc: 'ลิงก์และเอกสารที่คุณปักหมุดไว้ด้วยปุ่มรูปดาว (บันทึกไว้ในเบราว์เซอร์นี้เท่านั้น)',
      pills: '<span class="stat-pill">' + I('star', { size: 15 }) + '<strong>' + fmt(fl.length) + '</strong> รายการ</span>'
    });
    var body = fl.length
      ? '<div class="link-grid">' + fl.map(function (x) { return tileHTML(x, { showPath: true }); }).join('') + '</div>'
      : emptyHTML('ยังไม่มีรายการโปรด', 'กดปุ่มรูปดาว ☆ ที่ลิงก์หรือเอกสารใดก็ได้ เพื่อปักหมุดไว้ที่นี่', 'star', true);
    return { title: 'รายการโปรด · ' + CONFIG.title, html: '<div class="view" data-color="orange">' + hero + '<div class="container page-single">' + body + '</div></div>' };
  }

  function viewIcons() {
    var names = window.PortalIcons.names;
    var hero = pageHeroHTML({
      color: 'blue', icon: 'layout-grid',
      crumbs: [{ title: 'หน้าหลัก', href: '#/', icon: 'home' }, { title: 'ไอคอน' }],
      kicker: 'สำหรับผู้ดูแลเนื้อหา', title: 'ไอคอนที่ใช้ได้',
      desc: 'คลิกที่ไอคอนเพื่อคัดลอกชื่อ แล้วนำไปใส่ในช่องไอคอนที่หน้า Admin (หรือใส่ Emoji แทนก็ได้)',
      pills: '<span class="stat-pill"><strong>' + names.length + '</strong> ไอคอน</span>'
    });
    var grid = '<div class="icon-gallery">' + names.map(function (n) {
      return '<button type="button" class="icon-cell" data-copy="' + esc(n) + '">' + I(n, { size: 26 }) + '<code>' + esc(n) + '</code></button>';
    }).join('') + '</div>';
    return { title: 'ไอคอน · ' + CONFIG.title, html: '<div class="view" data-color="blue">' + hero + '<div class="container page-single">' + grid + '</div></div>' };
  }

  function viewNotFound() {
    return {
      title: 'ไม่พบหน้า · ' + CONFIG.title,
      html: '<div class="view"><div class="container page-single" style="padding-top:64px">' +
        emptyHTML('ไม่พบหน้าที่คุณต้องการ', 'หมวดหมู่นี้อาจถูกย้ายหรือลบไปแล้ว ลองค้นหาอีกครั้ง', 'compass', true) + '</div></div>'
    };
  }

  function emptyHTML(title, text, icon, homeBtn) {
    return '<div class="empty-state" data-color="blue"><span class="icon-tile">' + I(icon || 'info', { size: 26 }) + '</span>' +
      '<h2' + (homeBtn ? ' tabindex="-1"' : '') + '>' + esc(title) + '</h2><p>' + esc(text) + '</p>' +
      (homeBtn ? '<a class="btn" href="#/">' + I('home', { size: 18 }) + 'กลับหน้าหลัก</a>' : '') + '</div>';
  }

  /* ---------------------------------------------------------------------
   *  Router
   * ------------------------------------------------------------------- */
  function route() {
    var h = location.hash;
    if (h.indexOf('#/') !== 0) return { view: 'home' };
    var p;
    try { p = decodeURIComponent(h.slice(2)); } catch (e) { p = h.slice(2); }
    p = p.replace(/^\/+|\/+$/g, '');
    if (!p) return { view: 'home' };
    if (p === 'favorites') return { view: 'favorites' };
    if (p === '_icons') return { view: 'icons' };
    var node = PAGES.get(p.split('/').pop());
    return node ? { view: 'node', node: node } : { view: 'notfound' };
  }

  function render(opts) {
    opts = opts || {};
    var main = document.getElementById('main'), y = window.scrollY, v, r = { view: STATUS };
    if (STATUS === 'loading') v = viewLoading();
    else if (STATUS === 'error') v = viewError();
    else {
      r = route();
      if (r.view === 'home') v = viewHome();
      else if (r.view === 'favorites') v = viewFavorites();
      else if (r.view === 'icons') v = viewIcons();
      else if (r.view === 'node') v = viewNode(r.node);
      else v = viewNotFound();
    }

    main.classList.toggle('no-anim', !!opts.keepScroll);
    main.innerHTML = v.html;
    document.title = v.title;
    document.getElementById('fav-btn').classList.toggle('is-active', r.view === 'favorites');
    updateFavCount();

    if (r.view === 'node' && !isLocked(r.node)) {
      // หน้าในหมวดที่ปลดล็อกแล้ว: โหลดเนื้อหาของหน้านี้และหมวดย่อยถัดไป
      [r.node].concat(r.node.children).forEach(function (n) { if (!n._loaded && !isLocked(n)) loadNodeBlocks(n); });
    }

    if (opts.keepScroll) { window.scrollTo(0, y); return; }
    window.scrollTo(0, 0);
    if (!opts.initial && STATUS === 'ready') {
      var h1 = main.querySelector('.lock-card h2, h1, h2[tabindex]');
      if (h1) h1.focus({ preventScroll: true });
    }
  }

  /* ---------------------------------------------------------------------
   *  Data loading & unlock
   * ------------------------------------------------------------------- */
  function load() {
    STATUS = 'loading';
    render({ initial: true });
    Store.loadAll(Store.publicClient()).then(function (data) {
      build(data);
      STATUS = 'ready';
      initShell();
      render({ initial: true });
    }).catch(function (err) {
      console.error('[Portal] load failed', err);
      LOAD_ERROR = err;
      STATUS = 'error';
      render({ initial: true });
    });
  }

  function fetchBlocks(node, password) {
    return Store.publicClient().rpc('unlock_page', { p_page_id: node.id, p_password: password }).then(function (res) {
      if (res.error) throw res.error;
      return res.data || [];
    });
  }

  function loadNodeBlocks(node) {
    if (node._fetching) return;
    var lock = lockRoot(node);
    node._fetching = true;
    fetchBlocks(node, UNLOCK[lock.id]).then(function (blocks) {
      node.blocks = blocks; node._loaded = true; node._fetching = false;
      recount();
      var r = route();
      if (r.view === 'node' && (r.node === node || r.node === node.parent)) render({ keepScroll: true });
    }).catch(function () {
      node._fetching = false;
      delete UNLOCK[lock.id];
      var r = route();
      if (r.view === 'node' && (r.node === node || r.node === node.parent)) render({ keepScroll: true });
    });
  }

  function submitUnlock(form) {
    var node = PAGES.get(form.getAttribute('data-unlock'));
    var input = form.querySelector('input'), err = form.querySelector('.form-error'), btn = form.querySelector('button[type="submit"]');
    var pass = input.value;
    if (!node) return;
    if (!pass) { showErr('กรุณาใส่รหัสผ่าน'); input.focus(); return; }
    btn.disabled = true;
    btn.querySelector('span').textContent = 'กำลังตรวจสอบ…';
    fetchBlocks(node, pass).then(function (blocks) {
      var lock = lockRoot(node);
      UNLOCK[lock.id] = pass;
      node.blocks = blocks; node._loaded = true;
      recount();
      toast('ปลดล็อกแล้ว', 'unlock');
      render();
    }).catch(function (e) {
      btn.disabled = false;
      btn.querySelector('span').textContent = 'เข้าสู่หน้านี้';
      showErr(e && e.code === '28P01' ? 'รหัสผ่านไม่ถูกต้อง ลองอีกครั้ง' : 'ตรวจสอบรหัสไม่สำเร็จ กรุณาลองใหม่');
      input.select();
      input.focus();
    });
    function showErr(m) {
      err.innerHTML = I('alert', { size: 16 }) + '<span>' + esc(m) + '</span>';
      err.hidden = false;
      input.setAttribute('aria-invalid', 'true');
      input.setAttribute('aria-describedby', 'unlock-error');
    }
  }

  /* ---------------------------------------------------------------------
   *  Search palette
   * ------------------------------------------------------------------- */
  var Palette = (function () {
    var root = document.getElementById('palette');
    var input = document.getElementById('palette-input');
    var list = document.getElementById('palette-list');
    var count = 0, active = 0, lastFocus = null;

    function open() {
      if (!root.hidden) { input.focus(); input.select(); return; }
      lastFocus = document.activeElement;
      root.hidden = false;
      document.body.classList.add('no-scroll');
      input.value = '';
      update();
      input.focus(); // โฟกัสทันที เพื่อไม่ให้ตัวอักษรที่พิมพ์ต่อเนื่องหายไป
    }
    function close(restoreFocus) {
      if (root.hidden) return;
      root.hidden = true;
      document.body.classList.remove('no-scroll');
      if (restoreFocus !== false && lastFocus && lastFocus.focus && document.contains(lastFocus)) lastFocus.focus({ preventScroll: true });
    }
    function entryForNode(n) { return INDEX.find(function (e) { return e.type === 'category' && e.node === n; }); }
    function entryForKey(k) { return INDEX.find(function (e) { return e.type === 'link' && e.key === k; }); }
    function update() {
      var q = input.value, tokens = norm(q).split(' ').filter(Boolean), groups = [];
      if (STATUS !== 'ready') {
        list.innerHTML = '<div class="p-empty">' + I('search', { size: 36 }) + '<p>กำลังโหลดเนื้อหา…</p></div>';
        count = 0;
        return;
      }
      if (!tokens.length) {
        var fl = favs.slice(0, 5).map(entryForKey).filter(Boolean);
        if (fl.length) groups.push({ title: 'รายการโปรด', items: fl });
        groups.push({ title: 'หมวดหมู่หลัก', items: ROOTS.map(entryForNode).filter(Boolean) });
      } else {
        var res = search(tokens);
        var cats = res.filter(function (e) { return e.type === 'category'; });
        var links = res.filter(function (e) { return e.type === 'link'; });
        if (cats.length) groups.push({ title: 'หมวดหมู่ · ' + fmt(cats.length), items: cats.slice(0, 8) });
        if (links.length) groups.push({ title: 'ลิงก์และเอกสาร · ' + fmt(links.length), items: links.slice(0, 24) });
        // กลุ่มที่มีผลลัพธ์ตรงที่สุดขึ้นก่อน (Enter จะเปิดรายการที่ตรงที่สุดเสมอ)
        if (res.length && res[0].type === 'link') groups.reverse();
      }
      count = groups.reduce(function (s, g) { return s + g.items.length; }, 0);
      if (!count) {
        list.innerHTML = '<div class="p-empty">' + I('search', { size: 36 }) +
          '<p>ไม่พบผลลัพธ์สำหรับ “' + esc(q) + '”</p><span>ลองใช้คำค้นอื่น หรือค้นด้วยภาษาอังกฤษ</span></div>';
        input.removeAttribute('aria-activedescendant');
        return;
      }
      var idx = 0;
      list.innerHTML = groups.map(function (g) {
        return '<div role="group" aria-label="' + esc(g.title) + '"><div class="p-group-title">' + esc(g.title) + '</div>' +
          g.items.map(function (e) { return itemHTML(e, idx++, tokens); }).join('') + '</div>';
      }).join('');
      setActive(0, true);
    }
    function itemHTML(e, i, tokens) {
      var t = e.type === 'link' ? itemTarget(e.item) : { href: '#/' + e.node.path, kind: 'internal' };
      var kind = e.type === 'category'
        ? (isLocked(e.node) ? I('lock', { size: 15 }) : 'หมวดหมู่')
        : (t.kind === 'file' ? Store.kindLabel(itemKind(e.item)) : (t.kind === 'external' ? I('arrow-up-right', { size: 16 }) : ''));
      return '<a class="p-item" id="p-item-' + i + '" role="option" aria-selected="false" data-index="' + i + '" data-color="' + e.color + '" ' + aAttrs(t) + '>' +
        '<span class="p-icon">' + I(e.icon, { size: 19 }) + '</span>' +
        '<span class="p-text"><span class="p-title">' + highlight(e.title, tokens) + '</span>' +
        '<span class="p-path">' + esc(e.pathLabel) + '</span></span>' +
        '<span class="p-kind">' + kind + '</span>' +
        '<span class="p-enter" aria-hidden="true">' + I('corner-down-left', { size: 16 }) + '</span></a>';
    }
    function setActive(i, noScroll) {
      if (!count) return;
      active = (i + count) % count;
      list.querySelectorAll('.p-item').forEach(function (el) {
        var on = Number(el.getAttribute('data-index')) === active;
        el.classList.toggle('active', on);
        el.setAttribute('aria-selected', String(on));
        if (on) {
          input.setAttribute('aria-activedescendant', el.id);
          if (!noScroll) el.scrollIntoView({ block: 'nearest' });
        }
      });
      if (noScroll) list.scrollTop = 0;
    }

    input.addEventListener('input', update);
    input.addEventListener('keydown', function (e) {
      if (e.key === 'ArrowDown') { e.preventDefault(); setActive(active + 1); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); setActive(active - 1); }
      else if (e.key === 'Enter') {
        e.preventDefault();
        var el = document.getElementById('p-item-' + active);
        if (el) el.click();
      }
      else if (e.key === 'Escape') { e.preventDefault(); close(); }
      else if (e.key === 'Tab') { e.preventDefault(); }
    });
    list.addEventListener('mousemove', function (e) {
      var a = e.target.closest('.p-item');
      if (a && Number(a.getAttribute('data-index')) !== active) setActive(Number(a.getAttribute('data-index')), true);
    });
    list.addEventListener('click', function (e) {
      if (e.target.closest('.p-item')) close(false);
    });
    root.addEventListener('click', function (e) {
      if (e.target.closest('[data-close]')) close();
    });

    return { open: open, close: close, isOpen: function () { return !root.hidden; } };
  })();

  /* ---------------------------------------------------------------------
   *  Lightbox (แกลเลอรีรูป)
   * ------------------------------------------------------------------- */
  var Lightbox = (function () {
    var el = document.getElementById('lightbox'), list = [], idx = 0, lastFocus = null;
    function show() {
      var it = list[idx];
      el.querySelector('img').src = imageSrc(it);
      el.querySelector('img').alt = it.title || '';
      el.querySelector('figcaption').innerHTML = esc(it.title || '') + (it.description ? ' — ' + esc(it.description) : '') +
        (list.length > 1 ? ' <span style="opacity:.7">(' + (idx + 1) + '/' + list.length + ')</span>' : '') +
        ' <a href="' + esc(imageSrc(it)) + '" target="_blank" rel="noopener noreferrer">เปิดรูปเต็ม</a>';
      el.querySelectorAll('.lb-prev, .lb-next').forEach(function (b) { b.hidden = list.length < 2; });
    }
    function open(blockId, i) {
      var b = null;
      PAGES.forEach(function (n) { n.blocks.forEach(function (x) { if (x.id === blockId) b = x; }); });
      if (!b && HOME) HOME.blocks.forEach(function (x) { if (x.id === blockId) b = x; });
      if (!b) return;
      list = asList(b.items).filter(function (it) { return it && imageSrc(it); });
      idx = Math.max(0, Math.min(i, list.length - 1));
      lastFocus = document.activeElement;
      el.hidden = false;
      document.body.classList.add('no-scroll');
      show();
      el.querySelector('.lb-close').focus();
    }
    function close() {
      if (el.hidden) return;
      el.hidden = true;
      el.querySelector('img').src = '';
      document.body.classList.remove('no-scroll');
      if (lastFocus && document.contains(lastFocus)) lastFocus.focus({ preventScroll: true });
    }
    function step(d) { idx = (idx + d + list.length) % list.length; show(); }
    el.addEventListener('click', function (e) {
      if (e.target.closest('.lb-close') || e.target === el) close();
      else if (e.target.closest('.lb-prev')) step(-1);
      else if (e.target.closest('.lb-next')) step(1);
    });
    document.addEventListener('keydown', function (e) {
      if (el.hidden) return;
      if (e.key === 'Escape') close();
      else if (e.key === 'ArrowLeft') step(-1);
      else if (e.key === 'ArrowRight') step(1);
      else if (e.key === 'Tab') { e.preventDefault(); el.querySelector('.lb-close').focus(); }
    });
    return { open: open, close: close };
  })();

  /* ---------------------------------------------------------------------
   *  Toast
   * ------------------------------------------------------------------- */
  var toastTimer;
  function toast(msg, icon) {
    var el = document.getElementById('toast');
    el.innerHTML = I(icon || 'info', { size: 18 }) + '<span>' + esc(msg) + '</span>';
    el.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { el.classList.remove('show'); }, 2600);
  }

  /* ---------------------------------------------------------------------
   *  Shell & events
   * ------------------------------------------------------------------- */
  function initShell() {
    var brand = document.getElementById('brand');
    var title = String(CONFIG.title || ''), org = String(CONFIG.orgName || '');
    var rest = (org && title.indexOf(org) === 0) ? title.slice(org.length).trim() : title;
    brand.innerHTML = (CONFIG.logo
        ? '<img class="brand-logo" src="' + esc(CONFIG.logo) + '" alt="' + esc(org || title) + '" width="192" height="30">'
        : '<span class="brand-name">' + esc(org) + '</span>') +
      (rest ? '<span class="brand-sep" aria-hidden="true"></span><span class="brand-text"><span class="brand-name">' + esc(rest) + '</span>' +
        (CONFIG.brandTagline ? '<span class="brand-tag">' + esc(CONFIG.brandTagline) + '</span>' : '') + '</span>' : '');
    brand.setAttribute('aria-label', title + ' — หน้าหลัก');

    document.querySelectorAll('[data-icon]').forEach(function (el) {
      el.innerHTML = I(el.getAttribute('data-icon'), { size: Number(el.getAttribute('data-size')) || 20 });
    });

    var y = new Date().getFullYear() + 543;
    var copyName = (org && title.indexOf(org) > -1) ? title : (org ? org + ' · ' + title : title);
    document.getElementById('footer-copy').textContent = '© ' + y + ' ' + copyName;
    document.getElementById('footer-note').textContent = CONFIG.footerNote || '';
    document.getElementById('footer-mark').innerHTML = CONFIG.mark ? '<img src="' + esc(CONFIG.mark) + '" alt="" width="18" height="18">' : '';
  }

  document.addEventListener('click', function (e) {
    var el;
    if ((el = e.target.closest('[data-fav]'))) { e.preventDefault(); toggleFav(el.getAttribute('data-fav'), el); return; }
    if ((el = e.target.closest('[data-open-search]'))) { e.preventDefault(); Palette.open(); return; }
    if ((el = e.target.closest('[data-lightbox]'))) { e.preventDefault(); Lightbox.open(el.getAttribute('data-lightbox'), Number(el.getAttribute('data-index'))); return; }
    if ((el = e.target.closest('[data-retry]'))) { e.preventDefault(); load(); return; }
    if ((el = e.target.closest('[data-toggle-pass]'))) {
      var inp = document.getElementById(el.getAttribute('data-toggle-pass')), show = inp.type === 'password';
      inp.type = show ? 'text' : 'password';
      el.innerHTML = I(show ? 'eye-off' : 'eye', { size: 18 });
      el.setAttribute('aria-label', show ? 'ซ่อนรหัสผ่าน' : 'แสดงรหัสผ่าน');
      return;
    }
    if ((el = e.target.closest('[data-copy]'))) {
      var txt = el.getAttribute('data-copy');
      var done = function () { toast('คัดลอก "' + txt + '" แล้ว', 'check'); };
      try { navigator.clipboard.writeText(txt).then(done, function () { toast('ชื่อไอคอน: ' + txt, 'info'); }); }
      catch (err) { toast('ชื่อไอคอน: ' + txt, 'info'); }
      return;
    }
    if ((el = e.target.closest('[data-skip]'))) { e.preventDefault(); document.getElementById('main').focus(); return; }
    if ((el = e.target.closest('a[data-placeholder]'))) {
      e.preventDefault();
      toast('ลิงก์นี้ยังไม่ได้ตั้งค่าปลายทาง', 'info');
    }
  });

  document.addEventListener('submit', function (e) {
    var form = e.target.closest('[data-unlock]');
    if (form) { e.preventDefault(); submitUnlock(form); }
  });

  document.addEventListener('keydown', function (e) {
    var tag = (e.target.tagName || '').toLowerCase();
    var typing = tag === 'input' || tag === 'textarea' || e.target.isContentEditable;
    if ((e.key === 'k' || e.key === 'K') && (e.metaKey || e.ctrlKey)) { e.preventDefault(); Palette.open(); return; }
    if (e.key === '/' && !typing && !Palette.isOpen()) { e.preventDefault(); Palette.open(); }
  });

  window.addEventListener('hashchange', function () {
    var h = location.hash;
    if (h && h !== '#' && h.indexOf('#/') !== 0) return; // anchor ปกติ ไม่ใช่การเปลี่ยนหน้า
    Palette.close(false);
    Lightbox.close();
    render();
  });

  initShell();
  load();
})();
