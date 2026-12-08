/* =========================================================================
 *  Precise Portal — admin.js
 *  เข้าสู่ระบบด้วยรหัสผ่าน → จัดการหน้า · Block · ลิงก์ · ไฟล์ · รหัสผ่านหน้า
 * ========================================================================= */
(function () {
  'use strict';

  var Store = window.PortalStore, B = Store.backend;
  var db = Store.adminClient();
  var I = function (n, o) { return window.PortalIcons.svg(n, o); };
  var esc = function (s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  };
  var $ = function (sel, root) { return (root || document).querySelector(sel); };
  var $$ = function (sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); };
  var clone = function (o) { return JSON.parse(JSON.stringify(o)); };
  var asList = function (v) { return Array.isArray(v) ? v : []; };
  var rid = function () {
    var a = new Uint8Array(6); (window.crypto || window.msCrypto).getRandomValues(a);
    return Array.prototype.map.call(a, function (x) { return ('0' + x.toString(16)).slice(-2); }).join('');
  };
  var uuid = function () { return window.crypto && crypto.randomUUID ? crypto.randomUUID() : rid() + rid() + rid(); };

  var COLORS = [['', 'ตามหมวดแม่'], ['orange', 'ส้ม'], ['green', 'เขียว'], ['blue', 'น้ำเงิน']];
  var TEMPLATES = {
    links:     { label: 'ลิงก์ (Hyperlink)',     icon: 'link',        group: 'items', desc: 'ปุ่มลิงก์ไปเว็บไซต์ ระบบงาน หรือไฟล์ แสดงเป็นไทล์พร้อมไอคอน' },
    documents: { label: 'เอกสาร / ไฟล์',         icon: 'file-text',   group: 'items', desc: 'รายการไฟล์ PDF, Word, Excel, PowerPoint พร้อมปุ่มดาวน์โหลด' },
    gallery:   { label: 'แกลเลอรีรูปภาพ',        icon: 'image',       group: 'items', desc: 'รูปภาพเพื่อการสื่อสาร คลิกเพื่อดูขนาดใหญ่' },
    cards:     { label: 'การ์ด',                 icon: 'layout-grid', group: 'items', desc: 'การ์ดมีรูปปก หัวข้อ คำอธิบาย และลิงก์ เหมาะกับข่าวหรือโครงการ' },
    banner:    { label: 'ประกาศ (Banner)',       icon: 'megaphone',   group: 'body',  desc: 'กล่องประกาศเด่น พร้อมปุ่มและรูปประกอบ' },
    text:      { label: 'ข้อความ',               icon: 'type',        group: 'body',  desc: 'ย่อหน้าข้อความ รองรับตัวหนาและหัวข้อย่อย' }
  };
  var TPL_COLOR = { links: 'blue', documents: 'green', gallery: 'orange', cards: 'blue', banner: 'orange', text: 'green' };
  var MIME_BY_EXT = {
    pdf: 'application/pdf', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp',
    doc: 'application/msword', docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    xls: 'application/vnd.ms-excel', xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    ppt: 'application/vnd.ms-powerpoint', pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    txt: 'text/plain', csv: 'text/csv', zip: 'application/zip'
  };
  var ALLOWED = Object.keys(MIME_BY_EXT).map(function (k) { return MIME_BY_EXT[k]; });
  var MAX_SIZE = 50 * 1024 * 1024;
  var RESERVED = ['home', 'favorites', 'admin'];

  var S = { pages: [], blocks: [], settings: {}, sel: 'home', dirty: false, filter: '' };

  /* =====================================================================
   *  Utilities
   * =================================================================== */
  var toastTimer;
  function toast(msg, icon) {
    var el = $('#toast');
    el.innerHTML = I(icon || 'check', { size: 18 }) + '<span>' + esc(msg) + '</span>';
    el.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { el.classList.remove('show'); }, 2800);
  }

  function errText(e) {
    var code = e && (e.code || e.statusCode), msg = String(e && (e.message || e.error_description || e.error) || e || '');
    if (code === '42501' || /row-level security|not_authorized|permission/i.test(msg)) return 'ไม่มีสิทธิ์ทำรายการนี้ — กรุณาออกจากระบบแล้วเข้าใหม่';
    if (code === '23505') return 'รหัสหน้า (ID) นี้ถูกใช้แล้ว กรุณาใช้ชื่ออื่น';
    if (code === '23514' || code === '22P02') return 'ข้อมูลบางช่องไม่ถูกต้อง กรุณาตรวจสอบอีกครั้ง';
    if (/JWT|token.*expired|refresh_token/i.test(msg)) return 'การเข้าสู่ระบบหมดอายุ — กรุณาเข้าสู่ระบบใหม่';
    if (/password_too_short/.test(msg)) return 'รหัสผ่านต้องมีอย่างน้อย 4 ตัวอักษร';
    if (/Payload too large|maximum allowed size|exceeded/i.test(msg)) return 'ไฟล์ใหญ่เกินกำหนด (สูงสุด 50 MB)';
    if (/mime type|invalid_mime/i.test(msg)) return 'ไม่รองรับไฟล์ชนิดนี้';
    if (/Failed to fetch|NetworkError|network/i.test(msg)) return 'เชื่อมต่อเซิร์ฟเวอร์ไม่ได้ ตรวจสอบอินเทอร์เน็ตแล้วลองใหม่';
    return msg || 'เกิดข้อผิดพลาด กรุณาลองใหม่';
  }
  function fail(e) { console.error('[Admin]', e); toast(errText(e), 'alert'); }
  function check(res) { if (res.error) throw res.error; return res.data; }

  function busy(btn, on, label) {
    if (!btn) return;
    if (on) {
      btn.dataset.html = btn.innerHTML;
      btn.disabled = true;
      btn.innerHTML = '<span class="spinner" style="border-color:rgba(0,0,0,.15);border-top-color:currentColor"></span>' + esc(label || 'กำลังบันทึก…');
    } else if (btn.dataset.html) {
      btn.disabled = false;
      btn.innerHTML = btn.dataset.html;
    }
  }

  function paintIcons(root) {
    $$('[data-icon]', root).forEach(function (el) {
      el.innerHTML = I(el.getAttribute('data-icon'), { size: Number(el.getAttribute('data-size')) || 18 });
    });
  }

  /* =====================================================================
   *  Data helpers
   * =================================================================== */
  var order = function (a, b) { return (a.sort_order - b.sort_order) || String(a.title || a.created_at).localeCompare(String(b.title || b.created_at), 'th'); };
  function byId(id) { return S.pages.find(function (p) { return p.id === id; }) || null; }
  function childrenOf(id) {
    return S.pages.filter(function (p) { return (p.parent_id || null) === (id || null) && p.id !== 'home'; }).sort(order);
  }
  function descendants(id) {
    var out = [];
    (function walk(x) { childrenOf(x).forEach(function (c) { out.push(c); walk(c.id); }); })(id);
    return out;
  }
  function trailOf(p) { var t = []; var guard = 0; while (p && guard++ < 40) { t.unshift(p); p = byId(p.parent_id); } return t; }
  function pathOf(p) { return trailOf(p).map(function (x) { return x.id; }).join('/'); }
  function lockOf(p) { var guard = 0; while (p && guard++ < 40) { if (p.is_protected) return p; p = byId(p.parent_id); } return null; }
  function colorOf(p) { var guard = 0; while (p && guard++ < 40) { if (p.color) return p.color; p = byId(p.parent_id); } return 'blue'; }
  function blocksOf(id) { return S.blocks.filter(function (b) { return b.page_id === id; }).sort(order); }
  function itemCount(b) { return asList(b.items).length; }
  function publicUrl(p) {
    var base = location.origin + location.pathname.replace(/[^/]*$/, '');
    return base + (p && p.id !== 'home' ? '#/' + pathOf(p) : '');
  }

  function reload() {
    return Store.loadAll(db).then(function (d) {
      S.pages = d.pages; S.blocks = d.blocks; S.settings = d.settings || {};
      if (S.sel !== '__settings' && !byId(S.sel)) S.sel = 'home';
      renderTree();
      renderEditor();
    });
  }

  /* =====================================================================
   *  Auth
   * =================================================================== */
  function show(view) {
    $('#boot-view').hidden = view !== 'boot';
    $('#login-view').hidden = view !== 'login';
    $('#app-view').hidden = view !== 'app';
  }

  function showLogin(msg) {
    show('login');
    var err = $('#login-error');
    if (msg) { err.innerHTML = I('alert', { size: 16 }) + '<span>' + esc(msg) + '</span>'; err.hidden = false; }
    else err.hidden = true;
    var inp = $('#login-pass');
    inp.value = '';
    setTimeout(function () { inp.focus(); }, 30);
  }

  function enterApp() {
    show('app');
    return reload().catch(function (e) { fail(e); });
  }

  function verifyAdmin() {
    return db.rpc('is_admin').then(function (res) {
      if (res.error) throw res.error;
      if (res.data !== true) {
        return db.auth.signOut().then(function () { throw new Error('not_admin'); });
      }
    });
  }

  $('#login-form').addEventListener('submit', function (e) {
    e.preventDefault();
    var inp = $('#login-pass'), btn = $('#login-form button[type="submit"]'), err = $('#login-error');
    var pass = inp.value;
    if (!pass) { inp.focus(); return; }
    err.hidden = true;
    inp.removeAttribute('aria-invalid');
    busy(btn, true, 'กำลังตรวจสอบ…');
    db.auth.signInWithPassword({ email: B.adminEmail, password: pass }).then(function (res) {
      if (res.error) throw res.error;
      return verifyAdmin();
    }).then(function () {
      busy(btn, false);
      return enterApp();
    }).catch(function (e2) {
      busy(btn, false);
      var m = /invalid login|invalid_credentials/i.test(e2 && e2.message) ? 'รหัสผ่านไม่ถูกต้อง'
        : (e2 && e2.message === 'not_admin') ? 'บัญชีนี้ไม่มีสิทธิ์ผู้ดูแล'
        : /rate limit|too many/i.test(e2 && e2.message) ? 'ลองหลายครั้งเกินไป กรุณารอสักครู่แล้วลองใหม่'
        : errText(e2);
      err.innerHTML = I('alert', { size: 16 }) + '<span>' + esc(m) + '</span>';
      err.hidden = false;
      inp.setAttribute('aria-invalid', 'true');
      inp.select();
    });
  });

  db.auth.onAuthStateChange(function (event) {
    if (event === 'SIGNED_OUT' && !$('#app-view').hidden) showLogin('ออกจากระบบแล้ว');
  });

  function logout() {
    guardDirty().then(function (ok) {
      if (!ok) return;
      S.dirty = false;
      db.auth.signOut().finally(function () { showLogin(); });
    });
  }

  /* =====================================================================
   *  Modal & confirm
   * =================================================================== */
  function openModal(o) {
    var root = $('#modal-root');
    var wrap = document.createElement('div');
    var id = 'm-' + rid();
    wrap.className = 'modal';
    wrap.innerHTML = '<div class="modal-backdrop"></div>' +
      '<div class="modal-panel' + (o.size === 'lg' ? ' lg' : '') + '" role="dialog" aria-modal="true" aria-labelledby="' + id + '">' +
        '<div class="modal-head"><h2 id="' + id + '">' + esc(o.title) + '</h2>' +
          '<button class="icon-act" type="button" data-m-close aria-label="ปิด">' + I('x', { size: 18 }) + '</button></div>' +
        '<div class="modal-body">' + (o.body || '') + '</div>' +
        (o.footer ? '<div class="modal-foot">' + o.footer + '</div>' : '') +
      '</div>';
    var last = document.activeElement;
    root.appendChild(wrap);
    document.body.classList.add('no-scroll');
    var m = {
      el: wrap,
      body: $('.modal-body', wrap),
      foot: $('.modal-foot', wrap),
      close: function () {
        if (!wrap.parentNode) return;
        wrap.parentNode.removeChild(wrap);
        if (!root.children.length) document.body.classList.remove('no-scroll');
        if (last && document.contains(last)) last.focus({ preventScroll: true });
      },
      tryClose: function () { if (o.onDismiss) o.onDismiss(m); else m.close(); }
    };
    wrap.addEventListener('click', function (e) {
      if (e.target.closest('[data-m-close]') || e.target.classList.contains('modal-backdrop')) m.tryClose();
    });
    wrap.addEventListener('keydown', function (e) {
      if (e.key === 'Escape') { e.stopPropagation(); m.tryClose(); }
      if (e.key === 'Tab') {
        var f = $$('button:not([disabled]), [href], input:not([type="hidden"]):not([disabled]), select, textarea, [tabindex]:not([tabindex="-1"])', wrap)
          .filter(function (x) { return x.offsetParent !== null; });
        if (!f.length) return;
        if (e.shiftKey && document.activeElement === f[0]) { e.preventDefault(); f[f.length - 1].focus(); }
        else if (!e.shiftKey && document.activeElement === f[f.length - 1]) { e.preventDefault(); f[0].focus(); }
      }
    });
    setTimeout(function () {
      var first = $('[autofocus]', wrap) || $('.modal-body input, .modal-body select, .modal-body textarea, .modal-body button', wrap) || $('[data-m-close]', wrap);
      if (first) first.focus();
    }, 20);
    return m;
  }

  function confirmDialog(o) {
    return new Promise(function (resolve) {
      var m = openModal({
        title: o.title || 'ยืนยัน',
        body: '<div class="confirm-text">' + o.html + '</div>',
        footer: '<button class="abtn ghost" type="button" data-no>' + esc(o.cancel || 'ยกเลิก') + '</button>' +
          '<button class="abtn ' + (o.danger ? 'danger-solid' : 'primary') + '" type="button" data-yes autofocus>' + esc(o.ok || 'ตกลง') + '</button>',
        onDismiss: function (mm) { mm.close(); resolve(false); }
      });
      m.el.addEventListener('click', function (e) {
        if (e.target.closest('[data-yes]')) { m.close(); resolve(true); }
        else if (e.target.closest('[data-no]')) { m.close(); resolve(false); }
      });
    });
  }

  function guardDirty() {
    if (!S.dirty) return Promise.resolve(true);
    return confirmDialog({
      title: 'มีการแก้ไขที่ยังไม่บันทึก',
      html: 'ข้อมูลที่แก้ไขในฟอร์มยังไม่ได้บันทึก ต้องการออกจากหน้านี้โดยไม่บันทึกหรือไม่?',
      ok: 'ออกโดยไม่บันทึก', cancel: 'กลับไปแก้ไขต่อ', danger: true
    }).then(function (ok) { if (ok) S.dirty = false; return ok; });
  }

  window.addEventListener('beforeunload', function (e) {
    if (S.dirty || $('.modal')) { e.preventDefault(); e.returnValue = ''; }
  });

  /* =====================================================================
   *  Sidebar tree
   * =================================================================== */
  function renderTree() {
    var q = S.filter.trim().toLowerCase();
    var match = function (p) { return !q || (p.title + ' ' + (p.subtitle || '') + ' ' + p.id).toLowerCase().indexOf(q) > -1; };
    var keep = function (p) { return match(p) || descendants(p.id).some(match); };
    function item(p, depth, label, icon) {
      var flags = (p.is_protected ? I('lock', { size: 13 }) : '') + (p.is_hidden ? I('eye-off', { size: 13 }) : '');
      return '<button type="button" class="tree-item' + (S.sel === p.id ? ' active' : '') + (p.is_hidden ? ' is-hidden' : '') + '" data-select="' + esc(p.id) + '" ' +
        'data-color="' + colorOf(p) + '" style="--d:' + depth + '"' + (S.sel === p.id ? ' aria-current="page"' : '') + '>' +
        '<span class="ti-icon">' + I(icon || p.icon || 'folder', { size: 15 }) + '</span>' +
        '<span class="ti-label">' + esc(label || p.title) + '</span>' + (flags ? '<span class="ti-flags">' + flags + '</span>' : '') + '</button>';
    }
    function walk(id, depth) {
      return childrenOf(id).filter(keep).map(function (p) { return item(p, depth) + walk(p.id, depth + 1); }).join('');
    }
    var home = byId('home');
    var html = '<button type="button" class="tree-item' + (S.sel === '__settings' ? ' active' : '') + '" data-select="__settings" data-color="orange" style="--d:0">' +
        '<span class="ti-icon">' + I('settings', { size: 15 }) + '</span><span class="ti-label">ตั้งค่าเว็บไซต์ (หน้าต้อนรับ)</span></button>' +
      (home ? item(home, 0, 'หน้าแรก (Home)', 'home') : '') +
      '<div class="tree-sep" role="separator"></div>' + walk(null, 0);
    $('#page-tree').innerHTML = html;
  }

  function select(id) {
    if (id === S.sel) return;
    guardDirty().then(function (ok) {
      if (!ok) return;
      S.sel = id;
      renderTree();
      renderEditor(true);
    });
  }

  /* =====================================================================
   *  Page editor
   * =================================================================== */
  function renderEditor(focus) {
    S.dirty = false;
    var ed = $('#editor');
    if (S.sel === '__settings') ed.innerHTML = settingsHTML();
    else {
      var p = byId(S.sel);
      ed.innerHTML = p ? pageHTML(p) : '<div class="ed-wrap"><div class="empty-box">ไม่พบหน้านี้</div></div>';
    }
    var vs = $('#view-site');
    if (vs) vs.href = S.sel === '__settings' ? publicUrl(null) : publicUrl(byId(S.sel));
    if (focus) { ed.scrollTop = 0; window.scrollTo(0, 0); var h = $('h1', ed); if (h) { h.setAttribute('tabindex', '-1'); h.focus({ preventScroll: true }); } }
  }

  function crumbsHTML(p) {
    var t = trailOf(p);
    var sep = I('chevron-right', { size: 13 });
    return '<nav class="ed-crumbs" aria-label="ตำแหน่ง"><button type="button" data-select="home">' + 'หน้าแรก' + '</button>' +
      t.filter(function (x) { return x.id !== 'home'; }).map(function (x, i, a) {
        return sep + (i === a.length - 1 ? '<span>' + esc(x.title) + '</span>' : '<button type="button" data-select="' + esc(x.id) + '">' + esc(x.title) + '</button>');
      }).join('') + '</nav>';
  }

  function pageHTML(p) {
    var isHome = p.id === 'home', color = colorOf(p), lock = lockOf(p), siblings = childrenOf(p.parent_id), idx = siblings.indexOf(p);
    var flags = (p.is_hidden ? '<span class="flag hidden">' + I('eye-off', { size: 13 }) + 'ซ่อนอยู่</span>' : '') +
      (p.is_protected ? '<span class="flag lock">' + I('lock', { size: 13 }) + 'ล็อกด้วยรหัสผ่าน</span>'
        : lock ? '<span class="flag lock">' + I('lock', { size: 13 }) + 'ล็อกตามหมวด “' + esc(lock.title) + '”</span>' : '');
    var head = (isHome ? '' : crumbsHTML(p)) +
      '<div class="ed-head"><span class="icon-tile lg" data-color="' + color + '">' + I(isHome ? 'home' : (p.icon || 'folder'), { size: 30 }) + '</span>' +
        '<div class="ed-head-text"><h1>' + esc(isHome ? 'หน้าแรก (Home)' : p.title) + '</h1>' +
          '<div class="ed-url">' + (isHome ? '<span>Block ในหน้านี้จะแสดงบนหน้าแรกของ Portal ต่อจากส่วนต้อนรับ</span>'
            : '<span>ลิงก์หน้า: <a href="' + esc(publicUrl(p)) + '" target="_blank" rel="noopener">' + esc('#/' + pathOf(p)) + '</a></span>') + flags + '</div></div>' +
        '<div class="ed-actions">' +
          '<a class="abtn ghost sm" href="' + esc(publicUrl(p)) + '" target="_blank" rel="noopener">' + I('eye', { size: 16 }) + 'ดูหน้านี้</a>' +
          (isHome ? '' :
            '<button class="icon-act" type="button" data-act="move-page" data-dir="-1" title="เลื่อนขึ้น" aria-label="เลื่อนหน้าขึ้น"' + (idx <= 0 ? ' disabled' : '') + '>' + I('arrow-up', { size: 16 }) + '</button>' +
            '<button class="icon-act" type="button" data-act="move-page" data-dir="1" title="เลื่อนลง" aria-label="เลื่อนหน้าลง"' + (idx >= siblings.length - 1 ? ' disabled' : '') + '>' + I('arrow-down', { size: 16 }) + '</button>' +
            '<button class="abtn danger sm" type="button" data-act="delete-page">' + I('trash', { size: 16 }) + 'ลบหน้า</button>') +
        '</div></div>';

    return '<div class="ed-wrap" data-color="' + color + '">' + head +
      blocksCardHTML(p) +
      subpagesCardHTML(p) +
      (isHome ? '' : pageInfoCardHTML(p) + accessCardHTML(p)) +
      '</div>';
  }

  function blocksCardHTML(p) {
    var list = blocksOf(p.id);
    var rows = list.map(function (b, i) {
      var t = TEMPLATES[b.template] || { label: b.template, icon: 'folder' };
      var meta = [t.label];
      if (t.group === 'items') meta.push(itemCount(b) + ' รายการ');
      else if (b.body) meta.push(esc(String(b.body).replace(/\s+/g, ' ').slice(0, 60)) + (b.body.length > 60 ? '…' : ''));
      return '<div class="row' + (b.is_hidden ? ' is-hidden' : '') + '" data-color="' + (b.settings && b.settings.color || TPL_COLOR[b.template] || 'blue') + '">' +
        '<span class="row-ic">' + I(t.icon, { size: 20 }) + '</span>' +
        '<div class="row-info"><div class="row-title"><button type="button" data-act="edit-block" data-id="' + esc(b.id) + '">' + esc(b.title || '(ไม่มีหัวข้อ)') + '</button></div>' +
          '<div class="row-meta">' + meta.join(' · ') + (b.is_hidden ? ' <span class="flag hidden">' + I('eye-off', { size: 12 }) + 'ซ่อนอยู่</span>' : '') + '</div></div>' +
        '<div class="row-acts">' +
          '<button class="abtn ghost sm" type="button" data-act="edit-block" data-id="' + esc(b.id) + '">' + I('pencil', { size: 15 }) + 'แก้ไข</button>' +
          '<button class="icon-act" type="button" data-act="move-block" data-id="' + esc(b.id) + '" data-dir="-1" title="เลื่อนขึ้น" aria-label="เลื่อน Block ขึ้น"' + (i === 0 ? ' disabled' : '') + '>' + I('arrow-up', { size: 16 }) + '</button>' +
          '<button class="icon-act" type="button" data-act="move-block" data-id="' + esc(b.id) + '" data-dir="1" title="เลื่อนลง" aria-label="เลื่อน Block ลง"' + (i === list.length - 1 ? ' disabled' : '') + '>' + I('arrow-down', { size: 16 }) + '</button>' +
          '<button class="icon-act" type="button" data-act="toggle-block" data-id="' + esc(b.id) + '" title="' + (b.is_hidden ? 'แสดง' : 'ซ่อน') + '" aria-label="' + (b.is_hidden ? 'แสดง Block' : 'ซ่อน Block') + '">' + I(b.is_hidden ? 'eye' : 'eye-off', { size: 16 }) + '</button>' +
          '<button class="icon-act danger" type="button" data-act="delete-block" data-id="' + esc(b.id) + '" title="ลบ" aria-label="ลบ Block">' + I('trash', { size: 16 }) + '</button>' +
        '</div></div>';
    }).join('');
    return '<section class="card"><div class="card-head"><div class="grow"><h2>' + I('layers', { size: 19 }) + 'Block เนื้อหา</h2>' +
        '<p>เพิ่ม/ลบ/เรียงลำดับ Block และเลือก Template ได้ — แสดงบนหน้าเว็บตามลำดับนี้</p></div>' +
        '<button class="abtn primary sm" type="button" data-act="add-block">' + I('plus', { size: 16 }) + 'เพิ่ม Block</button></div>' +
      '<div class="card-body">' + (rows ? '<div class="row-list">' + rows + '</div>'
        : '<div class="empty-box">ยังไม่มี Block ในหน้านี้<br><button class="abtn primary sm" type="button" data-act="add-block">' + I('plus', { size: 16 }) + 'เพิ่ม Block แรก</button></div>') +
      '</div></section>';
  }

  function subpagesCardHTML(p) {
    var isHome = p.id === 'home';
    var list = childrenOf(isHome ? null : p.id);
    var rows = list.map(function (c, i) {
      var nb = blocksOf(c.id).length, ns = childrenOf(c.id).length;
      return '<div class="row' + (c.is_hidden ? ' is-hidden' : '') + '" data-color="' + colorOf(c) + '">' +
        '<span class="row-ic">' + I(c.icon || 'folder', { size: 20 }) + '</span>' +
        '<div class="row-info"><div class="row-title"><button type="button" data-select="' + esc(c.id) + '">' + esc(c.title) + '</button></div>' +
          '<div class="row-meta">' + nb + ' Block · ' + ns + ' หมวดย่อย' +
            (c.is_protected ? ' <span class="flag lock">' + I('lock', { size: 12 }) + 'รหัสผ่าน</span>' : '') +
            (c.is_hidden ? ' <span class="flag hidden">' + I('eye-off', { size: 12 }) + 'ซ่อนอยู่</span>' : '') + '</div></div>' +
        '<div class="row-acts">' +
          '<button class="abtn ghost sm" type="button" data-select="' + esc(c.id) + '">' + I('pencil', { size: 15 }) + 'จัดการ</button>' +
          '<button class="icon-act" type="button" data-act="move-child" data-id="' + esc(c.id) + '" data-dir="-1" aria-label="เลื่อนขึ้น"' + (i === 0 ? ' disabled' : '') + '>' + I('arrow-up', { size: 16 }) + '</button>' +
          '<button class="icon-act" type="button" data-act="move-child" data-id="' + esc(c.id) + '" data-dir="1" aria-label="เลื่อนลง"' + (i === list.length - 1 ? ' disabled' : '') + '>' + I('arrow-down', { size: 16 }) + '</button>' +
        '</div></div>';
    }).join('');
    var parentAttr = isHome ? '' : esc(p.id);
    return '<section class="card"><div class="card-head"><div class="grow"><h2>' + I('folder', { size: 19 }) + (isHome ? 'หมวดหมู่หลัก' : 'หมวดย่อย') + '</h2>' +
        '<p>' + (isHome ? 'การ์ดหมวดหมู่ที่แสดงบนหน้าแรก' : 'หน้าย่อยภายใต้หมวดนี้') + '</p></div>' +
        '<button class="abtn ghost sm" type="button" data-act="new-page" data-parent="' + parentAttr + '">' + I('plus', { size: 16 }) + (isHome ? 'เพิ่มหมวดหมู่' : 'เพิ่มหมวดย่อย') + '</button></div>' +
      '<div class="card-body">' + (rows ? '<div class="row-list">' + rows + '</div>' : '<div class="empty-box">ยังไม่มี' + (isHome ? 'หมวดหมู่' : 'หมวดย่อย') + '</div>') + '</div></section>';
  }

  function colorField(name, value, autoLabel) {
    return '<div class="swatches" role="radiogroup">' + COLORS.map(function (c) {
      return '<label class="swatch"' + (c[0] ? ' data-color="' + c[0] + '"' : '') + '><input type="radio" name="' + name + '" value="' + c[0] + '"' + ((value || '') === c[0] ? ' checked' : '') + '>' +
        '<span><i class="' + (c[0] ? '' : 'auto') + '"></i>' + esc(c[0] ? c[1] : (autoLabel || c[1])) + '</span></label>';
    }).join('') + '</div>';
  }

  function iconField(name, value, extra) {
    return '<div class="inp-group"><span class="icon-preview" data-icon-preview="' + name + '">' + I(value || 'folder', { size: 20 }) + '</span>' +
      '<input class="inp" name="' + name + '" value="' + esc(value || '') + '" placeholder="เช่น target, users หรือ Emoji" autocomplete="off"' + (extra || '') + '>' +
      '<button class="abtn ghost" type="button" data-act="pick-icon" data-target="' + name + '">เลือก</button></div>';
  }

  function parentOptions(p) {
    var bad = p ? [p.id].concat(descendants(p.id).map(function (d) { return d.id; })) : [];
    var out = '<option value="">— หมวดหมู่หลัก (แสดงบนหน้าแรก) —</option>';
    (function walk(id, depth) {
      childrenOf(id).forEach(function (c) {
        if (bad.indexOf(c.id) > -1) return;
        out += '<option value="' + esc(c.id) + '"' + (p && p.parent_id === c.id ? ' selected' : '') + '>' + new Array(depth + 1).join('　') + esc(c.title) + '</option>';
        walk(c.id, depth + 1);
      });
    })(null, 0);
    return out;
  }

  function pageInfoCardHTML(p) {
    return '<section class="card"><form id="page-form" novalidate>' +
      '<div class="card-head"><div class="grow"><h2>' + I('pencil', { size: 19 }) + 'ข้อมูลหน้า</h2><p>ชื่อ คำอธิบาย ไอคอน สี และตำแหน่งของหน้า</p></div></div>' +
      '<div class="card-body"><div class="form-grid">' +
        '<div class="f"><label for="pf-title">ชื่อหน้า <span class="req">*</span></label><input class="inp" id="pf-title" name="title" value="' + esc(p.title) + '" maxlength="200" required></div>' +
        '<div class="f"><label for="pf-subtitle">ชื่อรอง / ภาษาอังกฤษ</label><input class="inp" id="pf-subtitle" name="subtitle" value="' + esc(p.subtitle || '') + '"></div>' +
        '<div class="f full"><label for="pf-desc">คำอธิบาย</label><textarea id="pf-desc" name="description" rows="2">' + esc(p.description || '') + '</textarea></div>' +
        '<div class="f"><span class="f-label">ไอคอน</span>' + iconField('icon', p.icon) + '</div>' +
        '<div class="f"><label for="pf-parent">อยู่ภายใต้หมวด</label><select id="pf-parent" name="parent_id">' + parentOptions(p) + '</select></div>' +
        '<div class="f full"><span class="f-label">สีประจำหมวด</span>' + colorField('color', p.color, p.parent_id ? 'ตามหมวดแม่' : 'อัตโนมัติ') + '</div>' +
        '<div class="f full"><label for="pf-kw">คำค้นเพิ่มเติม</label><input class="inp" id="pf-kw" name="keywords" value="' + esc(asList(p.keywords).join(', ')) + '" placeholder="คั่นด้วยเครื่องหมายจุลภาค เช่น OKR, KPI">' +
          '<span class="f-hint">ช่วยให้ค้นหาหน้านี้เจอง่ายขึ้น</span></div>' +
        '<label class="check full"><input type="checkbox" name="is_hidden"' + (p.is_hidden ? ' checked' : '') + '><span><strong>ซ่อนหน้านี้</strong> — ผู้เข้าชมจะไม่เห็นหน้านี้และหมวดย่อยทั้งหมด (Admin ยังแก้ไขได้)</span></label>' +
        '<div class="f full"><span class="f-hint">รหัสหน้า (ID): <code>' + esc(p.id) + '</code> — ใช้เป็นลิงก์ภายใน เช่น <code>#/' + esc(p.id) + '</code></span></div>' +
      '</div></div>' +
      '<div class="card-foot"><button class="abtn primary" type="submit">' + I('check', { size: 17 }) + 'บันทึกข้อมูลหน้า</button></div>' +
    '</form></section>';
  }

  function accessCardHTML(p) {
    var lock = lockOf(p), inherited = lock && lock !== p;
    var status = p.is_protected
      ? '<div class="note-box warn">' + I('lock', { size: 18 }) + '<div><strong>หน้านี้ล็อกด้วยรหัสผ่าน</strong><br>ผู้เข้าชมต้องใส่รหัสก่อนเห็นเนื้อหา (รวมถึงหมวดย่อยทั้งหมดที่อยู่ภายใต้หน้านี้) — ระบบเก็บรหัสแบบเข้ารหัส จึงดูรหัสเดิมไม่ได้ หากลืมให้ตั้งรหัสใหม่</div></div>'
      : inherited
        ? '<div class="note-box warn">' + I('lock', { size: 18 }) + '<div>หน้านี้ถูกล็อกตามหมวด <strong>“' + esc(lock.title) + '”</strong> (ใช้รหัสเดียวกัน) — ถ้าตั้งรหัสที่หน้านี้ จะใช้รหัสของหน้านี้แทน</div></div>'
        : '<div class="note-box">' + I('unlock', { size: 18 }) + '<div>หน้านี้เปิดให้ทุกคนเข้าได้ ตั้งรหัสผ่านหากต้องการจำกัดผู้เข้าถึง</div></div>';
    return '<section class="card"><form id="access-form" novalidate>' +
      '<div class="card-head"><div class="grow"><h2>' + I('lock', { size: 19 }) + 'รหัสผ่านสำหรับเข้าหน้านี้</h2><p>บางหน้าให้ใส่รหัสก่อนจึงเข้าดูได้</p></div></div>' +
      '<div class="card-body">' + status +
        '<div class="f" style="margin-top:14px;max-width:420px"><label for="af-pass">' + (p.is_protected ? 'ตั้งรหัสผ่านใหม่' : 'ตั้งรหัสผ่าน') + '</label>' +
          '<div class="field-pass"><input class="inp" id="af-pass" name="password" type="password" autocomplete="new-password" minlength="4" placeholder="อย่างน้อย 4 ตัวอักษร" style="height:44px">' +
          '<button class="pass-toggle" type="button" data-toggle-pass="af-pass" aria-label="แสดงรหัสผ่าน">' + I('eye', { size: 18 }) + '</button></div></div>' +
      '</div>' +
      '<div class="card-foot">' +
        (p.is_protected ? '<button class="abtn danger" type="button" data-act="remove-lock" style="margin-right:auto">' + I('unlock', { size: 16 }) + 'ยกเลิกการล็อก</button>' : '') +
        '<button class="abtn primary" type="submit">' + I('lock', { size: 16 }) + (p.is_protected ? 'เปลี่ยนรหัสผ่าน' : 'ล็อกหน้านี้ด้วยรหัสผ่าน') + '</button>' +
      '</div></form></section>';
  }

  function savePageInfo(form) {
    var p = byId(S.sel), fd = new FormData(form);
    var title = String(fd.get('title') || '').trim();
    if (!title) { var t = form.elements.title; t.setAttribute('aria-invalid', 'true'); t.focus(); toast('กรุณาใส่ชื่อหน้า', 'alert'); return; }
    var parent = String(fd.get('parent_id') || '') || null;
    var row = {
      title: title,
      subtitle: String(fd.get('subtitle') || '').trim() || null,
      description: String(fd.get('description') || '').trim() || null,
      icon: String(fd.get('icon') || '').trim() || null,
      color: String(fd.get('color') || '') || null,
      parent_id: parent,
      keywords: String(fd.get('keywords') || '').split(',').map(function (s) { return s.trim(); }).filter(Boolean),
      is_hidden: !!fd.get('is_hidden')
    };
    if (parent !== (p.parent_id || null)) row.sort_order = nextSort(childrenOf(parent));
    var btn = $('button[type="submit"]', form);
    busy(btn, true);
    db.from('pages').update(row).eq('id', p.id).then(check).then(function () {
      S.dirty = false;
      toast('บันทึกข้อมูลหน้าแล้ว');
      return reload();
    }).catch(function (e) { busy(btn, false); fail(e); });
  }

  function saveAccess(form, remove) {
    var p = byId(S.sel), pass = remove ? '' : String(form.elements.password.value || '');
    if (!remove && pass.length < 4) { form.elements.password.setAttribute('aria-invalid', 'true'); form.elements.password.focus(); toast('รหัสผ่านต้องมีอย่างน้อย 4 ตัวอักษร', 'alert'); return; }
    var go = remove
      ? confirmDialog({ title: 'ยกเลิกการล็อก', html: 'หน้า <strong>“' + esc(p.title) + '”</strong> จะเปิดให้ทุกคนเข้าดูได้โดยไม่ต้องใส่รหัส ยืนยันหรือไม่?', ok: 'ยกเลิกการล็อก', danger: true })
      : Promise.resolve(true);
    go.then(function (ok) {
      if (!ok) return;
      var btn = remove ? $('[data-act="remove-lock"]', form) : $('button[type="submit"]', form);
      busy(btn, true);
      db.rpc('admin_set_page_password', { p_page_id: p.id, p_password: pass }).then(check).then(function () {
        S.dirty = false;
        toast(remove ? 'ยกเลิกการล็อกแล้ว' : 'ตั้งรหัสผ่านของหน้านี้แล้ว', remove ? 'unlock' : 'lock');
        return reload();
      }).catch(function (e) { busy(btn, false); fail(e); });
    });
  }

  function nextSort(list) { return list.reduce(function (m, x) { return Math.max(m, x.sort_order || 0); }, 0) + 10; }

  function reorder(table, list, id, dir) {
    var i = list.findIndex(function (x) { return x.id === id; }), j = i + dir;
    if (i < 0 || j < 0 || j >= list.length) return Promise.resolve();
    var arr = list.slice(); var t = arr[i]; arr[i] = arr[j]; arr[j] = t;
    var updates = [];
    arr.forEach(function (x, k) { var so = (k + 1) * 10; if (x.sort_order !== so) updates.push({ id: x.id, sort_order: so }); });
    return Promise.all(updates.map(function (u) {
      return db.from(table).update({ sort_order: u.sort_order }).eq('id', u.id).then(check);
    })).then(reload);
  }

  /* ---------- New page ---------- */
  function slugify(s) {
    return String(s || '').normalize('NFKD').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 48);
  }
  function uniqueId(base) {
    var id = base, n = 2;
    while (byId(id) || RESERVED.indexOf(id) > -1) id = base + '-' + (n++);
    return id;
  }

  function newPage(parentId) {
    guardDirty().then(function (ok) {
      if (!ok) return;
      var parent = parentId ? byId(parentId) : null;
      var m = openModal({
        title: parent ? 'เพิ่มหมวดย่อยใน “' + parent.title + '”' : 'เพิ่มหมวดหมู่หลัก',
        body: '<form id="np-form" novalidate><div class="form-grid">' +
          '<div class="f full"><label for="np-title">ชื่อหน้า <span class="req">*</span></label><input class="inp" id="np-title" name="title" maxlength="200" required autofocus placeholder="เช่น สวัสดิการพนักงาน"></div>' +
          '<div class="f full"><label for="np-id">รหัสหน้า (ใช้ในลิงก์) <span class="req">*</span></label><input class="inp" id="np-id" name="id" maxlength="64" placeholder="เช่น benefits" autocomplete="off">' +
            '<span class="f-hint">ภาษาอังกฤษตัวเล็ก ตัวเลข และ - เท่านั้น · ลิงก์จะเป็น <code id="np-preview">#/…</code></span></div>' +
          '<div class="f"><label for="np-sub">ชื่อรอง / ภาษาอังกฤษ</label><input class="inp" id="np-sub" name="subtitle"></div>' +
          '<div class="f"><label for="np-parent">อยู่ภายใต้หมวด</label><select id="np-parent" name="parent_id">' + parentOptions(null).replace('value="' + esc(parentId || '') + '"', 'value="' + esc(parentId || '') + '" selected') + '</select></div>' +
          '<div class="f full"><span class="f-label">ไอคอน</span>' + iconField('icon', parent ? '' : 'folder') + '</div>' +
          '<div class="f full"><span class="f-label">สี</span>' + colorField('color', parent ? '' : 'blue', parent ? 'ตามหมวดแม่' : 'อัตโนมัติ') + '</div>' +
        '</div></form>',
        footer: '<button class="abtn ghost" type="button" data-m-close>ยกเลิก</button><button class="abtn primary" type="button" data-np-save>' + I('plus', { size: 16 }) + 'สร้างหน้า</button>'
      });
      var f = $('#np-form', m.el), idTouched = false;
      var syncPreview = function () {
        var pid = f.elements.parent_id.value, pp = pid ? byId(pid) : null;
        $('#np-preview', m.el).textContent = '#/' + (pp ? pathOf(pp) + '/' : '') + (f.elements.id.value || '…');
      };
      f.addEventListener('input', function (e) {
        if (e.target.name === 'id') { idTouched = true; e.target.value = e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, ''); }
        if (e.target.name === 'title' && !idTouched) {
          var s = slugify(e.target.value);
          f.elements.id.value = s ? uniqueId(s) : '';
        }
        if (e.target.name === 'subtitle' && !idTouched && !slugify(f.elements.title.value)) {
          var s2 = slugify(e.target.value);
          f.elements.id.value = s2 ? uniqueId(s2) : '';
        }
        if (e.target.name === 'icon') previewIcon(f, 'icon');
        syncPreview();
      });
      f.addEventListener('change', syncPreview);
      wireFormClicks(m.el, f);
      f.addEventListener('submit', function (e) { e.preventDefault(); save(); });
      $('[data-np-save]', m.el).addEventListener('click', save);
      syncPreview();

      function save() {
        var title = f.elements.title.value.trim(), id = f.elements.id.value.trim();
        if (!title) { f.elements.title.setAttribute('aria-invalid', 'true'); f.elements.title.focus(); return toast('กรุณาใส่ชื่อหน้า', 'alert'); }
        if (!id) id = uniqueId('page-' + rid().slice(0, 4));
        if (!/^[a-z0-9][a-z0-9-]{0,63}$/.test(id)) { f.elements.id.setAttribute('aria-invalid', 'true'); f.elements.id.focus(); return toast('รหัสหน้าต้องขึ้นต้นด้วย a-z หรือ 0-9 และใช้ได้เฉพาะ a-z 0-9 -', 'alert'); }
        if (byId(id) || RESERVED.indexOf(id) > -1) { f.elements.id.setAttribute('aria-invalid', 'true'); f.elements.id.focus(); return toast('รหัสหน้านี้ถูกใช้แล้ว', 'alert'); }
        var pid = f.elements.parent_id.value || null;
        var row = {
          id: id, parent_id: pid, title: title,
          subtitle: f.elements.subtitle.value.trim() || null,
          icon: f.elements.icon.value.trim() || null,
          color: (f.querySelector('input[name="color"]:checked') || {}).value || null,
          sort_order: nextSort(childrenOf(pid))
        };
        var btn = $('[data-np-save]', m.el);
        busy(btn, true, 'กำลังสร้าง…');
        db.from('pages').insert(row).then(check).then(function () {
          m.close();
          S.sel = id;
          toast('สร้างหน้า “' + title + '” แล้ว');
          return reload();
        }).then(function () { renderEditor(true); }).catch(function (e) { busy(btn, false); fail(e); });
      }
    });
  }

  function deletePage() {
    var p = byId(S.sel);
    if (!p || p.id === 'home') return;
    var desc = descendants(p.id), ids = [p.id].concat(desc.map(function (d) { return d.id; }));
    var blocks = S.blocks.filter(function (b) { return ids.indexOf(b.page_id) > -1; });
    var files = [];
    blocks.forEach(function (b) { files = files.concat(Store.filesOfBlock(b)); });
    confirmDialog({
      title: 'ลบหน้า',
      html: 'ต้องการลบหน้า <strong>“' + esc(p.title) + '”</strong> ใช่หรือไม่?<br><br>' +
        'สิ่งที่จะถูกลบด้วย: <strong>' + desc.length + '</strong> หมวดย่อย · <strong>' + blocks.length + '</strong> Block · <strong>' + files.length + '</strong> ไฟล์แนบ<br>' +
        '<span class="note">การลบไม่สามารถย้อนกลับได้</span>',
      ok: 'ลบถาวร', danger: true
    }).then(function (ok) {
      if (!ok) return;
      db.from('pages').delete().eq('id', p.id).then(check).then(function () {
        removeFiles(files);
        S.sel = p.parent_id || 'home';
        toast('ลบหน้าแล้ว', 'trash');
        return reload();
      }).catch(fail);
    });
  }

  /* =====================================================================
   *  Blocks
   * =================================================================== */
  function chooseTemplate(pageId) {
    var m = openModal({
      title: 'เลือก Template ของ Block',
      size: 'lg',
      body: '<div class="tpl-grid">' + Object.keys(TEMPLATES).map(function (k) {
        var t = TEMPLATES[k];
        return '<button type="button" class="tpl" data-tpl="' + k + '" data-color="' + TPL_COLOR[k] + '">' +
          '<span class="row-ic">' + I(t.icon, { size: 22 }) + '</span><strong>' + esc(t.label) + '</strong><span class="d">' + esc(t.desc) + '</span>' +
          miniPreview(k) + '</button>';
      }).join('') + '</div>'
    });
    m.el.addEventListener('click', function (e) {
      var b = e.target.closest('[data-tpl]');
      if (!b) return;
      m.close();
      editBlock(null, pageId, b.getAttribute('data-tpl'));
    });
  }

  function miniPreview(k) {
    var cell = function (style) { return '<i style="' + style + '"></i>'; };
    if (k === 'links' || k === 'cards' || k === 'gallery') {
      return '<span class="tpl-mini" style="grid-template-columns:repeat(3,1fr)">' + [0, 1, 2].map(function () { return cell(k === 'links' ? 'height:14px;align-self:center' : 'height:100%'); }).join('') + '</span>';
    }
    if (k === 'documents') return '<span class="tpl-mini">' + cell('height:9px') + cell('height:9px') + cell('height:9px') + '</span>';
    if (k === 'banner') return '<span class="tpl-mini" style="grid-template-columns:2fr 1fr">' + cell('height:100%') + cell('height:100%;opacity:.6') + '</span>';
    return '<span class="tpl-mini">' + cell('height:7px;width:90%') + cell('height:7px;width:100%') + cell('height:7px;width:60%') + '</span>';
  }

  function newItem(template) {
    return { id: rid(), kind: template === 'gallery' || template === 'documents' ? 'file' : 'link', title: '', description: '', url: '', newTab: true, icon: '', tag: '' };
  }
  function defaultTitle(t) {
    return { links: 'ลิงก์ที่เกี่ยวข้อง', documents: 'เอกสารดาวน์โหลด', gallery: 'ภาพกิจกรรม', cards: 'ข่าวและโครงการ', banner: 'ประกาศ', text: 'เกี่ยวกับหน้านี้' }[t] || '';
  }
  function itemKindOf(it) { return it.kind || (it.file && it.file.path ? 'file' : 'link'); }

  function editBlock(block, pageId, template) {
    var isNew = !block;
    var draft = clone(block || {
      id: null, page_id: pageId, template: template, title: defaultTitle(template), subtitle: '', body: '',
      items: TEMPLATES[template].group === 'items' ? [newItem(template)] : [], settings: {}, is_hidden: false
    });
    draft.items = asList(draft.items).map(function (it) { it = Object.assign({}, it); it.kind = itemKindOf(it); if (!it.id) it.id = rid(); return it; });
    draft.settings = Object.assign({}, draft.settings || {});
    var before = isNew ? [] : Store.filesOfBlock(block);
    var uploaded = [];
    var changed = false;
    var page = byId(draft.page_id);

    var m = openModal({
      title: (isNew ? 'เพิ่ม Block · ' : 'แก้ไข Block · ') + (page && page.id !== 'home' ? page.title : 'หน้าแรก'),
      size: 'lg',
      body: '',
      footer: '<button class="abtn ghost" type="button" data-cancel>ยกเลิก</button>' +
        '<button class="abtn primary" type="button" data-save>' + I('check', { size: 17 }) + (isNew ? 'เพิ่ม Block' : 'บันทึก Block') + '</button>',
      onDismiss: function () { cancel(); }
    });
    var body = m.body;

    function paint() {
      var sc = body.scrollTop;
      body.innerHTML = formHTML();
      body.scrollTop = sc;
    }

    function formHTML() {
      var t = TEMPLATES[draft.template], s = draft.settings;
      var tplOptions = Object.keys(TEMPLATES).filter(function (k) { return TEMPLATES[k].group === t.group; }).map(function (k) {
        return '<option value="' + k + '"' + (k === draft.template ? ' selected' : '') + '>' + esc(TEMPLATES[k].label) + '</option>';
      }).join('');
      var html = '<div class="sec-title">รูปแบบและหัวข้อ</div><div class="form-grid">' +
        '<div class="f"><label for="be-tpl">Template</label><select id="be-tpl" data-k="template">' + tplOptions + '</select>' +
          '<span class="f-hint">' + esc(t.desc) + '</span></div>' +
        '<div class="f"><span class="f-label">สีของ Block</span>' + colorField('be-color', s.color, 'ตามหน้า') + '</div>' +
        '<div class="f' + (draft.template === 'banner' ? ' full' : '') + '"><label for="be-title">หัวข้อ</label><input class="inp" id="be-title" data-k="title" value="' + esc(draft.title || '') + '" placeholder="หัวข้อของ Block (เว้นว่างได้)"></div>' +
        (draft.template !== 'banner' ? '<div class="f"><label for="be-sub">คำอธิบายใต้หัวข้อ</label><input class="inp" id="be-sub" data-k="subtitle" value="' + esc(draft.subtitle || '') + '" placeholder="ถ้าเว้นว่างจะแสดงจำนวนรายการ"></div>' : '') +
        '<label class="check full"><input type="checkbox" data-k="is_hidden"' + (draft.is_hidden ? ' checked' : '') + '><span>ซ่อน Block นี้ไว้ก่อน (ยังไม่แสดงบนหน้าเว็บ)</span></label>' +
      '</div>';

      if (draft.template === 'text') {
        html += '<div class="sec-title">ข้อความ</div><div class="f"><label for="be-body">เนื้อหา</label>' +
          '<textarea id="be-body" data-k="body" rows="9" placeholder="พิมพ์ข้อความ…">' + esc(draft.body || '') + '</textarea>' +
          '<span class="f-hint">เคล็ดลับ: เว้น 1 บรรทัดเพื่อขึ้นย่อหน้าใหม่ · **ข้อความ** = ตัวหนา · ขึ้นต้นบรรทัดด้วย - = หัวข้อย่อย · ลิงก์ https://… คลิกได้อัตโนมัติ</span></div>';
      } else if (draft.template === 'banner') {
        var bk = (s.buttonFile && s.buttonFile.path) || s._wantFile ? 'file' : 'link';
        html += '<div class="sec-title">เนื้อหาประกาศ</div><div class="form-grid">' +
          '<div class="f"><label for="be-badge">ป้ายกำกับ</label><input class="inp" id="be-badge" data-sk="badge" value="' + esc(s.badge || '') + '" placeholder="เช่น ประกาศ, ใหม่"></div>' +
          '<div class="f"><label for="be-btn">ข้อความบนปุ่ม</label><input class="inp" id="be-btn" data-sk="buttonLabel" value="' + esc(s.buttonLabel || '') + '" placeholder="เช่น อ่านเพิ่มเติม (เว้นว่าง = ไม่มีปุ่ม)"></div>' +
          '<div class="f full"><label for="be-body">ข้อความ</label><textarea id="be-body" data-k="body" rows="3">' + esc(draft.body || '') + '</textarea></div>' +
          '<div class="f full"><span class="f-label">ปุ่มลิงก์ไปที่</span>' +
            '<div class="seg" role="group" aria-label="ชนิดปลายทาง"><button type="button" data-act="banner-kind" data-kind="link" aria-pressed="' + (bk === 'link') + '">' + I('link', { size: 15 }) + 'ลิงก์ (URL)</button>' +
            '<button type="button" data-act="banner-kind" data-kind="file" aria-pressed="' + (bk === 'file') + '">' + I('upload', { size: 15 }) + 'ไฟล์</button></div>' +
            (bk === 'link'
              ? '<input class="inp" data-sk="buttonUrl" value="' + esc(s.buttonUrl || '') + '" placeholder="https://… หรือ #/ai-hub" style="margin-top:8px">'
              : '<div style="margin-top:8px">' + fileSlot(s.buttonFile, 'settings:buttonFile', false) + '</div>') + '</div>' +
          '<div class="f full"><span class="f-label">รูปประกอบ (ไม่บังคับ)</span>' + fileSlot(s.image, 'settings:image', true) + '</div>' +
        '</div>';
      } else {
        html += '<div class="sec-title">รายการใน Block (' + draft.items.length + ')</div><div class="items">' +
          draft.items.map(itemHTML).join('') + '</div>' +
          '<button class="abtn ghost" type="button" data-act="add-item" style="margin-top:12px;width:100%">' + I('plus', { size: 16 }) + 'เพิ่มรายการ</button>';
      }
      return html;
    }

    function itemHTML(it, i) {
      var tpl = draft.template, kind = it.kind, n = draft.items.length, imgOnly = tpl === 'gallery';
      var kindSeg = '<div class="seg" role="group" aria-label="ชนิดรายการ">' +
        '<button type="button" data-act="item-kind" data-i="' + i + '" data-kind="link" aria-pressed="' + (kind === 'link') + '">' + I('link', { size: 15 }) + (imgOnly ? 'URL รูป' : 'ลิงก์ (URL)') + '</button>' +
        '<button type="button" data-act="item-kind" data-i="' + i + '" data-kind="file" aria-pressed="' + (kind === 'file') + '">' + I('upload', { size: 15 }) + (imgOnly ? 'อัปโหลดรูป' : 'อัปโหลดไฟล์') + '</button></div>';
      var target = kind === 'file'
        ? '<div class="f full">' + fileSlot(it.file, 'item:' + i + ':file', imgOnly) + '</div>'
        : '<div class="f full"><label>' + (imgOnly ? 'URL ของรูปภาพ' : 'ลิงก์ (URL)') + '</label><input class="inp" data-i="' + i + '" data-ik="url" value="' + esc(it.url || '') + '" placeholder="' + (imgOnly ? 'https://…/image.jpg' : 'https://… หรือลิงก์ภายใน เช่น #/ai-hub') + '" inputmode="url">' +
          (imgOnly ? '' : '<label class="check" style="margin-top:4px"><input type="checkbox" data-i="' + i + '" data-ik="newTab"' + (it.newTab !== false ? ' checked' : '') + '><span>เปิดในแท็บใหม่</span></label>') + '</div>';
      return '<div class="item-card">' +
        '<div class="item-head"><span class="item-num">' + (i + 1) + '</span><span class="item-name">' + esc(it.title || 'รายการใหม่') + '</span>' +
          '<button class="icon-act" type="button" data-act="item-up" data-i="' + i + '" aria-label="เลื่อนขึ้น"' + (i === 0 ? ' disabled' : '') + '>' + I('arrow-up', { size: 15 }) + '</button>' +
          '<button class="icon-act" type="button" data-act="item-down" data-i="' + i + '" aria-label="เลื่อนลง"' + (i === n - 1 ? ' disabled' : '') + '>' + I('arrow-down', { size: 15 }) + '</button>' +
          '<button class="icon-act danger" type="button" data-act="item-remove" data-i="' + i + '" aria-label="ลบรายการ">' + I('trash', { size: 15 }) + '</button></div>' +
        '<div class="item-body"><div class="form-grid">' +
          '<div class="f full">' + kindSeg + '</div>' + target +
          '<div class="f"><label>ชื่อรายการ' + (imgOnly ? '' : ' <span class="req">*</span>') + '</label><input class="inp" data-i="' + i + '" data-ik="title" value="' + esc(it.title || '') + '" placeholder="' + (imgOnly ? 'คำบรรยายรูป' : 'เช่น ระบบลางาน') + '"></div>' +
          '<div class="f"><label>คำอธิบาย</label><input class="inp" data-i="' + i + '" data-ik="description" value="' + esc(it.description || '') + '"></div>' +
          (imgOnly ? '' :
            '<div class="f"><span class="f-label">ไอคอน</span>' + iconField('item-icon-' + i, it.icon, ' data-i="' + i + '" data-ik="icon"') + '</div>' +
            '<div class="f"><label>ป้ายกำกับ</label><input class="inp" data-i="' + i + '" data-ik="tag" value="' + esc(it.tag || '') + '" placeholder="เช่น ใหม่, Dashboard, แบบฟอร์ม"></div>') +
          (tpl === 'cards' ? '<div class="f full"><span class="f-label">รูปปกการ์ด (ไม่บังคับ)</span>' + fileSlot(it.image, 'item:' + i + ':image', true) + '</div>' : '') +
        '</div></div></div>';
    }

    function fileSlot(f, slot, imgOnly) {
      if (f && f.uploading) return '<div class="uploading"><span class="spin-dark"></span>กำลังอัปโหลด ' + esc(f.name) + '…</div>';
      if (f && f.path) {
        var kind = Store.fileKind(f.name || f.path, f.type);
        return '<div class="file-chip">' +
          (kind === 'img' ? '<img class="fc-thumb" src="' + esc(Store.fileUrl(f.path)) + '" alt="">' : '<span class="doc-type" data-kind="' + kind + '">' + I('file-text', { size: 16 }) + Store.kindLabel(kind) + '</span>') +
          '<div class="fc-info"><div class="fc-name">' + esc(f.name || f.path) + '</div><div class="fc-meta">' + esc(Store.fmtSize(f.size)) +
            ' · <a href="' + esc(Store.fileUrl(f.path)) + '" target="_blank" rel="noopener">เปิดดู</a></div></div>' +
          '<label class="abtn ghost sm" style="position:relative;overflow:hidden">' + I('refresh', { size: 15 }) + 'เปลี่ยน' +
            '<input type="file" data-upload="' + slot + '"' + (imgOnly ? ' accept="image/*"' : ' accept="' + ACCEPT + '"') + ' style="position:absolute;inset:0;opacity:0;cursor:pointer"></label>' +
          '<button class="icon-act danger" type="button" data-act="clear-file" data-slot="' + slot + '" aria-label="นำไฟล์ออก">' + I('x', { size: 15 }) + '</button></div>';
      }
      return '<label class="dropzone">' + I('upload', { size: 22 }) + '<strong>' + (imgOnly ? 'เลือกรูปภาพ' : 'เลือกไฟล์') + '</strong>' +
        '<span>' + (imgOnly ? 'PNG, JPG, GIF, WEBP' : 'PDF, Word, Excel, PowerPoint, รูปภาพ, TXT, CSV, ZIP') + ' · ไม่เกิน 50 MB — หรือลากไฟล์มาวาง</span>' +
        '<input type="file" data-upload="' + slot + '"' + (imgOnly ? ' accept="image/*"' : ' accept="' + ACCEPT + '"') + '></label>';
    }

    function getSlot(slot) {
      var p = slot.split(':');
      if (p[0] === 'settings') return draft.settings[p[1]];
      return draft.items[Number(p[1])] && draft.items[Number(p[1])][p[2]];
    }
    function setSlot(slot, val) {
      var p = slot.split(':');
      if (p[0] === 'settings') { if (val) draft.settings[p[1]] = val; else delete draft.settings[p[1]]; return; }
      var it = draft.items[Number(p[1])];
      if (!it) return;
      if (val) it[p[2]] = val; else delete it[p[2]];
      if (p[2] === 'file' && val && val.name && !it.title && draft.template !== 'gallery') {
        it.title = String(val.name).replace(/\.[a-z0-9]{2,5}$/i, '');
      }
    }

    function handleUpload(input) {
      var file = input.files && input.files[0], slot = input.getAttribute('data-upload');
      if (!file) return;
      var imgOnly = slot === 'settings:image' || /:image$/.test(slot) || draft.template === 'gallery';
      var err = validateFile(file, imgOnly);
      if (err) { toast(err, 'alert'); input.value = ''; return; }
      var prev = getSlot(slot);
      setSlot(slot, { uploading: true, name: file.name });
      changed = true;
      paint();
      uploadFile(file).then(function (meta) {
        uploaded.push(meta.path);
        if (prev && prev.path && uploaded.indexOf(prev.path) > -1) { removeFiles([prev.path]); uploaded.splice(uploaded.indexOf(prev.path), 1); }
        setSlot(slot, meta);
        paint();
        toast('อัปโหลด “' + file.name + '” แล้ว', 'upload');
      }).catch(function (e) {
        setSlot(slot, prev && prev.path ? prev : null);
        paint();
        fail(e);
      });
    }

    body.addEventListener('input', function (e) {
      var el = e.target, v = el.type === 'checkbox' ? el.checked : el.value;
      if (el.hasAttribute('data-k')) {
        draft[el.getAttribute('data-k')] = v;
        if (el.getAttribute('data-k') === 'template') paint();
      } else if (el.hasAttribute('data-sk')) {
        draft.settings[el.getAttribute('data-sk')] = v;
      } else if (el.hasAttribute('data-ik')) {
        var it = draft.items[Number(el.getAttribute('data-i'))];
        if (it) {
          it[el.getAttribute('data-ik')] = v;
          if (el.getAttribute('data-ik') === 'title') {
            var nm = el.closest('.item-card').querySelector('.item-name');
            if (nm) nm.textContent = v || 'รายการใหม่';
          }
          if (el.getAttribute('data-ik') === 'icon') {
            var pv = el.parentNode.querySelector('.icon-preview');
            if (pv) pv.innerHTML = I(v || 'folder', { size: 20 });
          }
        }
      } else if (el.name === 'be-color') {
        draft.settings.color = v || undefined;
      }
      changed = true;
    });
    body.addEventListener('change', function (e) {
      if (e.target.matches('input[type="file"][data-upload]')) handleUpload(e.target);
      else if (e.target.name === 'be-color') { draft.settings.color = e.target.value || undefined; changed = true; }
      else if (e.target.matches('select[data-k]')) { draft[e.target.getAttribute('data-k')] = e.target.value; changed = true; paint(); }
    });
    ['dragenter', 'dragover'].forEach(function (ev) {
      body.addEventListener(ev, function (e) { var dz = e.target.closest && e.target.closest('.dropzone'); if (dz) { e.preventDefault(); dz.classList.add('drag'); } });
    });
    body.addEventListener('dragleave', function (e) { var dz = e.target.closest && e.target.closest('.dropzone'); if (dz) dz.classList.remove('drag'); });
    body.addEventListener('drop', function (e) {
      var dz = e.target.closest && e.target.closest('.dropzone');
      if (!dz) return;
      e.preventDefault();
      dz.classList.remove('drag');
      var inp = dz.querySelector('input[type="file"]');
      if (e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files.length) {
        try { inp.files = e.dataTransfer.files; } catch (x) { /* older browsers */ }
        handleUpload({ files: e.dataTransfer.files, getAttribute: function () { return inp.getAttribute('data-upload'); }, value: '' });
      }
    });
    body.addEventListener('click', function (e) {
      var b = e.target.closest('[data-act]');
      if (!b) return;
      var act = b.getAttribute('data-act'), i = Number(b.getAttribute('data-i'));
      if (act === 'add-item') {
        draft.items.push(newItem(draft.template)); changed = true; paint();
        var cards = $$('.item-card', body); var last = cards[cards.length - 1];
        if (last) { last.scrollIntoView({ block: 'nearest' }); var inp = $('input[data-ik="title"], input[data-ik="url"]', last); if (inp) inp.focus(); }
      } else if (act === 'item-remove') {
        var it = draft.items[i];
        var go = it && (it.title || it.url || it.file) ? confirmDialog({ title: 'ลบรายการ', html: 'ลบรายการ <strong>“' + esc(it.title || 'ไม่มีชื่อ') + '”</strong> ออกจาก Block นี้?', ok: 'ลบรายการ', danger: true }) : Promise.resolve(true);
        go.then(function (ok) { if (ok) { draft.items.splice(i, 1); changed = true; paint(); } });
      } else if (act === 'item-up' || act === 'item-down') {
        var j = act === 'item-up' ? i - 1 : i + 1;
        if (j < 0 || j >= draft.items.length) return;
        var t = draft.items[i]; draft.items[i] = draft.items[j]; draft.items[j] = t; changed = true; paint();
        var btn = $$('.item-card', body)[j]; if (btn) { var ab = $('[data-act="' + act + '"]', btn); if (ab && !ab.disabled) ab.focus(); else btn.scrollIntoView({ block: 'nearest' }); }
      } else if (act === 'item-kind') {
        draft.items[i].kind = b.getAttribute('data-kind'); changed = true; paint();
      } else if (act === 'banner-kind') {
        if (b.getAttribute('data-kind') === 'file') draft.settings._wantFile = true;
        else { delete draft.settings._wantFile; delete draft.settings.buttonFile; }
        changed = true; paint();
      } else if (act === 'clear-file') {
        setSlot(b.getAttribute('data-slot'), null); changed = true; paint();
      } else if (act === 'pick-icon') {
        var inputEl = b.parentNode.querySelector('input');
        pickIcon(inputEl.value, function (name) {
          inputEl.value = name;
          inputEl.dispatchEvent(new Event('input', { bubbles: true }));
        });
      }
    });

    $('[data-cancel]', m.el).addEventListener('click', cancel);
    $('[data-save]', m.el).addEventListener('click', save);

    function cancel() {
      var go = changed ? confirmDialog({ title: 'ยกเลิกการแก้ไข', html: 'การแก้ไขใน Block นี้จะไม่ถูกบันทึก ยืนยันหรือไม่?', ok: 'ยกเลิกการแก้ไข', cancel: 'แก้ไขต่อ', danger: true }) : Promise.resolve(true);
      go.then(function (ok) {
        if (!ok) return;
        if (uploaded.length) removeFiles(uploaded);
        m.close();
      });
    }

    function save() {
      if (JSON.stringify(draft).indexOf('"uploading":true') > -1) return toast('กรุณารอให้อัปโหลดไฟล์เสร็จก่อน', 'alert');
      var t = TEMPLATES[draft.template];
      var items = [];
      if (t.group === 'items') {
        for (var i = 0; i < draft.items.length; i++) {
          var it = draft.items[i], out = { id: it.id || rid(), title: String(it.title || '').trim() };
          if (it.description && String(it.description).trim()) out.description = String(it.description).trim();
          if (draft.template !== 'gallery') {
            if (it.icon && String(it.icon).trim()) out.icon = String(it.icon).trim();
            if (it.tag && String(it.tag).trim()) out.tag = String(it.tag).trim();
          }
          if (it.kind === 'file') {
            if (!it.file || !it.file.path) return itemError(i, 'รายการที่ ' + (i + 1) + ': ยังไม่ได้อัปโหลดไฟล์');
            out.file = { path: it.file.path, name: it.file.name, size: it.file.size, type: it.file.type };
          } else {
            var url = String(it.url || '').trim();
            if (url && !/^(https?:\/\/|mailto:|tel:|#\/)/i.test(url)) {
              if (/^www\./i.test(url) || /^[a-z0-9.-]+\.[a-z]{2,}(\/|$)/i.test(url)) url = 'https://' + url;
              else return itemError(i, 'รายการที่ ' + (i + 1) + ': ลิงก์ต้องขึ้นต้นด้วย https:// หรือ #/');
            }
            if (draft.template === 'gallery' && !url) return itemError(i, 'รายการที่ ' + (i + 1) + ': ใส่ URL รูปหรืออัปโหลดรูป');
            out.url = url;
            if (it.newTab === false) out.newTab = false;
          }
          if (draft.template === 'cards' && it.image && it.image.path) out.image = { path: it.image.path, name: it.image.name, size: it.image.size, type: it.image.type };
          if (!out.title && draft.template !== 'gallery') return itemError(i, 'รายการที่ ' + (i + 1) + ': กรุณาใส่ชื่อรายการ');
          items.push(out);
        }
      }
      var settings = {};
      var s = draft.settings;
      if (s.color) settings.color = s.color;
      if (draft.template === 'banner') {
        ['badge', 'buttonLabel'].forEach(function (k) { if (s[k] && String(s[k]).trim()) settings[k] = String(s[k]).trim(); });
        if (s.buttonFile && s.buttonFile.path) settings.buttonFile = s.buttonFile;
        else if (s.buttonUrl && String(s.buttonUrl).trim()) {
          var bu = String(s.buttonUrl).trim();
          if (!/^(https?:\/\/|mailto:|tel:|#\/)/i.test(bu)) bu = /^www\./i.test(bu) ? 'https://' + bu : bu;
          settings.buttonUrl = bu;
        }
        if (s.image && s.image.path) settings.image = s.image;
      }
      var row = {
        page_id: draft.page_id, template: draft.template,
        title: String(draft.title || '').trim() || null,
        subtitle: draft.template === 'banner' ? null : (String(draft.subtitle || '').trim() || null),
        body: t.group === 'body' ? (String(draft.body || '').trim() || null) : null,
        items: items, settings: settings, is_hidden: !!draft.is_hidden
      };
      if (draft.template === 'text' && !row.body && !row.title) return toast('กรุณาใส่หัวข้อหรือข้อความ', 'alert');
      var btn = $('[data-save]', m.el);
      busy(btn, true);
      var q = isNew
        ? db.from('blocks').insert(Object.assign(row, { sort_order: nextSort(blocksOf(draft.page_id)) }))
        : db.from('blocks').update(row).eq('id', draft.id);
      q.then(check).then(function () {
        var after = Store.filesOfBlock(row);
        var orphan = before.concat(uploaded).filter(function (p, k, a) { return a.indexOf(p) === k && after.indexOf(p) === -1; });
        if (orphan.length) removeFiles(orphan);
        m.close();
        toast(isNew ? 'เพิ่ม Block แล้ว' : 'บันทึก Block แล้ว');
        return reload();
      }).catch(function (e) { busy(btn, false); fail(e); });
    }

    function itemError(i, msg) {
      toast(msg, 'alert');
      var card = $$('.item-card', body)[i];
      if (card) { card.scrollIntoView({ block: 'center', behavior: 'smooth' }); var f = $('input[data-ik="title"]', card); if (f && !f.value) { f.setAttribute('aria-invalid', 'true'); f.focus(); } }
    }

    paint();
  }

  var ACCEPT = '.pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.png,.jpg,.jpeg,.gif,.webp,.txt,.csv,.zip';

  function mimeOf(file) {
    var ext = (String(file.name).toLowerCase().match(/\.([a-z0-9]+)$/) || [])[1] || '';
    var t = file.type;
    if (!t || ALLOWED.indexOf(t) === -1) t = MIME_BY_EXT[ext] || t;
    return t;
  }
  function validateFile(file, imgOnly) {
    if (file.size > MAX_SIZE) return 'ไฟล์ใหญ่เกิน 50 MB';
    var t = mimeOf(file);
    if (ALLOWED.indexOf(t) === -1) return 'ไม่รองรับไฟล์ชนิดนี้ (รองรับ PDF, Word, Excel, PowerPoint, รูปภาพ, TXT, CSV, ZIP)';
    if (imgOnly && !/^image\//.test(t)) return 'กรุณาเลือกไฟล์รูปภาพ (PNG, JPG, GIF, WEBP)';
    return '';
  }
  function uploadFile(file) {
    var type = mimeOf(file);
    var ext = (String(file.name).toLowerCase().match(/\.([a-z0-9]+)$/) || [])[1] || '';
    var base = String(file.name).replace(/\.[^.]+$/, '').normalize('NFKD').replace(/[^A-Za-z0-9_-]+/g, '-').replace(/-+/g, '-').replace(/^-|-$/g, '').slice(0, 50) || 'file';
    var d = new Date();
    var path = 'uploads/' + d.getFullYear() + '/' + ('0' + (d.getMonth() + 1)).slice(-2) + '/' + uuid() + '-' + base + (ext ? '.' + ext : '');
    return db.storage.from(B.bucket).upload(path, file, { contentType: type, cacheControl: '3600', upsert: false }).then(function (res) {
      if (res.error) throw res.error;
      return { path: path, name: file.name, size: file.size, type: type };
    });
  }
  function removeFiles(paths) {
    paths = (paths || []).filter(Boolean);
    if (!paths.length) return Promise.resolve();
    return db.storage.from(B.bucket).remove(paths).then(function (res) {
      if (res.error) console.warn('[Admin] remove files failed', res.error);
    }).catch(function (e) { console.warn('[Admin] remove files failed', e); });
  }

  function moveBlock(id, dir) {
    var b = S.blocks.find(function (x) { return x.id === id; });
    if (!b) return;
    reorder('blocks', blocksOf(b.page_id), id, dir).catch(fail);
  }
  function toggleBlock(id) {
    var b = S.blocks.find(function (x) { return x.id === id; });
    if (!b) return;
    db.from('blocks').update({ is_hidden: !b.is_hidden }).eq('id', id).then(check).then(function () {
      toast(b.is_hidden ? 'แสดง Block แล้ว' : 'ซ่อน Block แล้ว', b.is_hidden ? 'eye' : 'eye-off');
      return reload();
    }).catch(fail);
  }
  function deleteBlock(id) {
    var b = S.blocks.find(function (x) { return x.id === id; });
    if (!b) return;
    var files = Store.filesOfBlock(b);
    confirmDialog({
      title: 'ลบ Block',
      html: 'ต้องการลบ Block <strong>“' + esc(b.title || TEMPLATES[b.template].label) + '”</strong> ใช่หรือไม่?' +
        (itemCount(b) ? '<br>รายการทั้งหมด ' + itemCount(b) + ' รายการ' + (files.length ? ' และไฟล์แนบ ' + files.length + ' ไฟล์' : '') + ' จะถูกลบด้วย' : '') +
        '<br><span class="note">การลบไม่สามารถย้อนกลับได้ — หากต้องการซ่อนชั่วคราว ให้ใช้ปุ่มซ่อน</span>',
      ok: 'ลบ Block', danger: true
    }).then(function (ok) {
      if (!ok) return;
      db.from('blocks').delete().eq('id', id).then(check).then(function () {
        removeFiles(files);
        toast('ลบ Block แล้ว', 'trash');
        return reload();
      }).catch(fail);
    });
  }

  /* =====================================================================
   *  Icon picker
   * =================================================================== */
  var UI_ICONS = ['chevron-right', 'arrow-right', 'arrow-left', 'arrow-up-right', 'corner-down-left', 'check', 'x', 'type', 'upload', 'download', 'eye', 'eye-off',
    'trash', 'pencil', 'plus', 'arrow-up', 'arrow-down', 'chevron-left', 'chevron-down', 'log-out', 'refresh', 'search'];
  function pickIcon(current, cb) {
    var names = window.PortalIcons.names.filter(function (n) { return UI_ICONS.indexOf(n) === -1; });
    var m = openModal({
      title: 'เลือกไอคอน',
      size: 'lg',
      body: '<input class="inp" type="search" placeholder="ค้นหาไอคอน (ภาษาอังกฤษ) เช่น user, chart" data-icon-filter autofocus>' +
        '<p class="f-hint" style="margin-top:6px">หรือพิมพ์ Emoji ลงในช่องไอคอนได้โดยตรง เช่น 🎯 📊</p>' +
        '<div class="icon-pick-grid">' + names.map(function (n) {
          return '<button type="button" class="icon-pick' + (n === current ? ' sel' : '') + '" data-pick="' + esc(n) + '">' + I(n, { size: 24 }) + '<span>' + esc(n) + '</span></button>';
        }).join('') + '</div>'
    });
    $('[data-icon-filter]', m.el).addEventListener('input', function (e) {
      var q = e.target.value.trim().toLowerCase();
      $$('[data-pick]', m.el).forEach(function (b) { b.hidden = q && b.getAttribute('data-pick').indexOf(q) === -1; });
    });
    m.el.addEventListener('click', function (e) {
      var b = e.target.closest('[data-pick]');
      if (b) { cb(b.getAttribute('data-pick')); m.close(); }
    });
  }
  function previewIcon(form, name) {
    var inp = form.elements[name], pv = form.querySelector('[data-icon-preview="' + name + '"]');
    if (inp && pv) pv.innerHTML = I(inp.value.trim() || 'folder', { size: 20 });
  }
  function wireFormClicks(root, form) {
    root.addEventListener('click', function (e) {
      var b = e.target.closest('[data-act="pick-icon"]');
      if (!b || !form.contains(b)) return;
      var name = b.getAttribute('data-target');
      pickIcon(form.elements[name].value, function (n) {
        form.elements[name].value = n;
        previewIcon(form, name);
        S.dirty = form.id !== 'np-form' ? true : S.dirty;
      });
    });
  }

  /* =====================================================================
   *  Site settings (หน้าต้อนรับ + Journey)
   * =================================================================== */
  var settingsDraft = null;
  function settingsHTML() {
    var s = settingsDraft = clone(S.settings || {});
    var j = s.journey = s.journey || { kicker: '', title: '', subtitle: '', steps: [], goal: {} };
    j.steps = asList(j.steps); j.goal = j.goal || {};
    return '<div class="ed-wrap" data-color="orange"><div class="ed-head"><span class="icon-tile lg" data-color="orange">' + I('settings', { size: 30 }) + '</span>' +
      '<div class="ed-head-text"><h1>ตั้งค่าเว็บไซต์</h1><div class="ed-url"><span>ข้อความต้อนรับบนหน้าแรก, เส้นทาง Transformation และส่วนท้ายเว็บ</span></div></div>' +
      '<div class="ed-actions"><a class="abtn ghost sm" href="' + esc(publicUrl(null)) + '" target="_blank" rel="noopener">' + I('eye', { size: 16 }) + 'ดูหน้าแรก</a></div></div>' +
      '<form id="settings-form" novalidate>' + settingsBodyHTML() + '</form></div>';
  }
  function settingsBodyHTML() {
    var s = settingsDraft, j = s.journey;
    var v = function (x) { return esc(x || ''); };
    return '<section class="card"><div class="card-head"><div class="grow"><h2>' + I('home', { size: 19 }) + 'ส่วนต้อนรับ (หน้าแรก)</h2></div></div><div class="card-body"><div class="form-grid">' +
        '<div class="f"><label>หัวข้อใหญ่</label><input class="inp" data-s="heroTitle" value="' + v(s.heroTitle) + '"></div>' +
        '<div class="f"><label>หัวข้อบรรทัดที่ 2 (สีไล่ระดับ)</label><input class="inp" data-s="heroAccent" value="' + v(s.heroAccent) + '"></div>' +
        '<div class="f full"><label>คำอธิบาย</label><textarea data-s="tagline" rows="2">' + v(s.tagline) + '</textarea></div>' +
        '<div class="f"><label>คำโปรยใต้ชื่อ Portal (มุมซ้ายบน)</label><input class="inp" data-s="brandTagline" value="' + v(s.brandTagline) + '"></div>' +
        '<div class="f"><label>ข้อความส่วนท้ายเว็บ</label><input class="inp" data-s="footerNote" value="' + v(s.footerNote) + '"></div>' +
      '</div></div></section>' +
      '<section class="card"><div class="card-head"><div class="grow"><h2>' + I('flag', { size: 19 }) + 'กล่องเส้นทาง (Journey)</h2><p>แสดงด้านขวาของส่วนต้อนรับ — เว้นหัวข้อว่างเพื่อซ่อน</p></div></div><div class="card-body"><div class="form-grid">' +
        '<div class="f"><label>คำนำ (ตัวเล็กด้านบน)</label><input class="inp" data-j="kicker" value="' + v(j.kicker) + '"></div>' +
        '<div class="f"><label>หัวข้อ</label><input class="inp" data-j="title" value="' + v(j.title) + '"></div>' +
        '<div class="f full"><label>คำอธิบาย</label><input class="inp" data-j="subtitle" value="' + v(j.subtitle) + '"></div>' +
      '</div>' +
      '<div class="sec-title" style="margin-top:20px">ขั้นตอน (' + j.steps.length + ')</div><div class="items">' +
        j.steps.map(function (st, i) {
          return '<div class="item-card"><div class="item-head"><span class="item-num">' + (i + 1) + '</span><span class="item-name">' + v(st.label || 'ขั้นตอนใหม่') + '</span>' +
            '<button class="icon-act" type="button" data-act="step-up" data-i="' + i + '" aria-label="เลื่อนขึ้น"' + (i === 0 ? ' disabled' : '') + '>' + I('arrow-up', { size: 15 }) + '</button>' +
            '<button class="icon-act" type="button" data-act="step-down" data-i="' + i + '" aria-label="เลื่อนลง"' + (i === j.steps.length - 1 ? ' disabled' : '') + '>' + I('arrow-down', { size: 15 }) + '</button>' +
            '<button class="icon-act danger" type="button" data-act="step-remove" data-i="' + i + '" aria-label="ลบขั้นตอน">' + I('trash', { size: 15 }) + '</button></div>' +
            '<div class="item-body"><div class="form-grid">' +
              '<div class="f"><label>ชื่อขั้นตอน</label><input class="inp" data-st="label" data-i="' + i + '" value="' + v(st.label) + '"></div>' +
              '<div class="f"><label>ลิงก์</label><input class="inp" data-st="link" data-i="' + i + '" value="' + v(st.link) + '" placeholder="#/industrial หรือ https://…"></div>' +
              '<div class="f full"><label>คำอธิบาย</label><input class="inp" data-st="desc" data-i="' + i + '" value="' + v(st.desc) + '"></div>' +
              '<div class="f full"><span class="f-label">สี</span>' + colorField('st-color-' + i, st.color, 'อัตโนมัติ') + '</div>' +
            '</div></div></div>';
        }).join('') + '</div>' +
      '<button class="abtn ghost" type="button" data-act="step-add" style="margin-top:12px;width:100%">' + I('plus', { size: 16 }) + 'เพิ่มขั้นตอน</button>' +
      '<div class="sec-title" style="margin-top:22px">เป้าหมายปลายทาง</div><div class="form-grid">' +
        '<div class="f"><label>คำนำ</label><input class="inp" data-g="caption" value="' + v(j.goal.caption) + '" placeholder="เป้าหมายปลายทาง"></div>' +
        '<div class="f"><label>ข้อความ (เว้นว่าง = ไม่แสดง)</label><input class="inp" data-g="label" value="' + v(j.goal.label) + '"></div>' +
        '<div class="f full"><label>ลิงก์</label><input class="inp" data-g="link" value="' + v(j.goal.link) + '" placeholder="#/ai-hub"></div>' +
      '</div></div>' +
      '<div class="card-foot"><button class="abtn primary" type="submit">' + I('check', { size: 17 }) + 'บันทึกการตั้งค่า</button></div></section>';
  }

  function settingsInput(e) {
    var el = e.target, s = settingsDraft, j = s.journey, v = el.value;
    if (el.hasAttribute('data-s')) s[el.getAttribute('data-s')] = v;
    else if (el.hasAttribute('data-j')) j[el.getAttribute('data-j')] = v;
    else if (el.hasAttribute('data-g')) j.goal[el.getAttribute('data-g')] = v;
    else if (el.hasAttribute('data-st')) {
      var st = j.steps[Number(el.getAttribute('data-i'))];
      st[el.getAttribute('data-st')] = v;
      if (el.getAttribute('data-st') === 'label') el.closest('.item-card').querySelector('.item-name').textContent = v || 'ขั้นตอนใหม่';
    } else if (/^st-color-/.test(el.name)) j.steps[Number(el.name.split('-')[2])].color = v || undefined;
    else return;
    S.dirty = true;
  }
  function settingsClick(b) {
    var j = settingsDraft.journey, i = Number(b.getAttribute('data-i')), act = b.getAttribute('data-act');
    if (act === 'step-add') j.steps.push({ label: '', desc: '', link: '' });
    else if (act === 'step-remove') j.steps.splice(i, 1);
    else if (act === 'step-up' && i > 0) j.steps.splice(i - 1, 0, j.steps.splice(i, 1)[0]);
    else if (act === 'step-down' && i < j.steps.length - 1) j.steps.splice(i + 1, 0, j.steps.splice(i, 1)[0]);
    else return;
    S.dirty = true;
    var f = $('#settings-form'), y = window.scrollY;
    f.innerHTML = settingsBodyHTML();
    window.scrollTo(0, y);
  }
  function saveSettings(form) {
    var s = clone(settingsDraft);
    s.journey.steps = s.journey.steps.filter(function (st) { return st.label && st.label.trim(); });
    if (!s.journey.title) s.journey = null;
    Object.keys(s).forEach(function (k) { if (typeof s[k] === 'string') s[k] = s[k].trim(); });
    var btn = $('button[type="submit"]', form);
    busy(btn, true);
    db.from('site_settings').upsert({ id: 1, data: s }).then(check).then(function () {
      S.dirty = false;
      toast('บันทึกการตั้งค่าแล้ว');
      return reload();
    }).catch(function (e) { busy(btn, false); fail(e); });
  }

  /* =====================================================================
   *  Change password
   * =================================================================== */
  function changePassword() {
    var m = openModal({
      title: 'เปลี่ยนรหัสผ่าน Admin',
      body: '<form id="cp-form" novalidate><div class="form-grid">' +
        '<div class="f full"><div class="note-box">' + I('info', { size: 18 }) + '<div>รหัสนี้ใช้เข้าหน้า Admin — ควรมีอย่างน้อย 10 ตัวอักษร ผสมตัวอักษรและตัวเลข และไม่ใช้ซ้ำกับระบบอื่น</div></div></div>' +
        '<div class="f full"><label for="cp-new">รหัสผ่านใหม่</label><div class="field-pass"><input class="inp" id="cp-new" type="password" autocomplete="new-password" minlength="10" style="height:44px" autofocus>' +
          '<button class="pass-toggle" type="button" data-toggle-pass="cp-new" aria-label="แสดงรหัสผ่าน">' + I('eye', { size: 18 }) + '</button></div></div>' +
        '<div class="f full"><label for="cp-again">ยืนยันรหัสผ่านใหม่</label><input class="inp" id="cp-again" type="password" autocomplete="new-password"></div>' +
      '</div></form>',
      footer: '<button class="abtn ghost" type="button" data-m-close>ยกเลิก</button><button class="abtn primary" type="button" data-cp-save>' + I('key', { size: 16 }) + 'เปลี่ยนรหัสผ่าน</button>'
    });
    var go = function () {
      var a = $('#cp-new', m.el), b = $('#cp-again', m.el);
      if (a.value.length < 10) { a.setAttribute('aria-invalid', 'true'); a.focus(); return toast('รหัสผ่านต้องมีอย่างน้อย 10 ตัวอักษร', 'alert'); }
      if (a.value !== b.value) { b.setAttribute('aria-invalid', 'true'); b.focus(); return toast('รหัสผ่านทั้งสองช่องไม่ตรงกัน', 'alert'); }
      var btn = $('[data-cp-save]', m.el);
      busy(btn, true);
      db.auth.updateUser({ password: a.value }).then(function (res) {
        if (res.error) throw res.error;
        m.close();
        toast('เปลี่ยนรหัสผ่านแล้ว — ครั้งหน้าใช้รหัสใหม่', 'key');
      }).catch(function (e) {
        busy(btn, false);
        fail(/same.*password|different from the old/i.test(e && e.message) ? new Error('รหัสใหม่ต้องไม่ซ้ำกับรหัสเดิม') : e);
      });
    };
    $('[data-cp-save]', m.el).addEventListener('click', go);
    $('#cp-form', m.el).addEventListener('submit', function (e) { e.preventDefault(); go(); });
  }

  /* =====================================================================
   *  Global events
   * =================================================================== */
  document.addEventListener('click', function (e) {
    var el;
    if ((el = e.target.closest('[data-toggle-pass]'))) {
      var inp = document.getElementById(el.getAttribute('data-toggle-pass')), showIt = inp.type === 'password';
      inp.type = showIt ? 'text' : 'password';
      el.innerHTML = I(showIt ? 'eye-off' : 'eye', { size: 18 });
      el.setAttribute('aria-label', showIt ? 'ซ่อนรหัสผ่าน' : 'แสดงรหัสผ่าน');
      return;
    }
    if (e.target.closest('.modal')) return; // ปุ่มใน modal จัดการเอง
    if ((el = e.target.closest('[data-select]'))) { e.preventDefault(); select(el.getAttribute('data-select')); return; }
    if (!(el = e.target.closest('[data-act]'))) return;
    var act = el.getAttribute('data-act'), id = el.getAttribute('data-id');
    if (act === 'logout') logout();
    else if (act === 'change-password') changePassword();
    else if (act === 'new-page') newPage(el.getAttribute('data-parent') || null);
    else if (act === 'delete-page') deletePage();
    else if (act === 'move-page') { var p = byId(S.sel); reorder('pages', childrenOf(p.parent_id), p.id, Number(el.getAttribute('data-dir'))).catch(fail); }
    else if (act === 'move-child') { var c = byId(id); reorder('pages', childrenOf(c.parent_id), c.id, Number(el.getAttribute('data-dir'))).catch(fail); }
    else if (act === 'add-block') chooseTemplate(S.sel);
    else if (act === 'edit-block') editBlock(S.blocks.find(function (b) { return b.id === id; }), null, null);
    else if (act === 'move-block') moveBlock(id, Number(el.getAttribute('data-dir')));
    else if (act === 'toggle-block') toggleBlock(id);
    else if (act === 'delete-block') deleteBlock(id);
    else if (act === 'remove-lock') saveAccess($('#access-form'), true);
    else if (act === 'pick-icon') {
      var form = el.closest('form'), name = el.getAttribute('data-target');
      if (form && form.id === 'page-form') pickIcon(form.elements[name].value, function (n) { form.elements[name].value = n; previewIcon(form, name); S.dirty = true; });
    }
    else if (/^step-/.test(act)) settingsClick(el);
  });

  document.addEventListener('submit', function (e) {
    var f = e.target;
    if (f.id === 'page-form') { e.preventDefault(); savePageInfo(f); }
    else if (f.id === 'access-form') { e.preventDefault(); saveAccess(f, false); }
    else if (f.id === 'settings-form') { e.preventDefault(); saveSettings(f); }
  });

  document.addEventListener('input', function (e) {
    var f = e.target.closest && e.target.closest('#editor form');
    if (!f) return;
    if (f.id === 'settings-form') return settingsInput(e);
    if (f.id === 'page-form') {
      if (e.target.name === 'icon') previewIcon(f, 'icon');
      e.target.removeAttribute('aria-invalid');
    }
    if (f.id !== 'access-form' || e.target.value) S.dirty = true;
  });
  document.addEventListener('change', function (e) {
    var f = e.target.closest && e.target.closest('#editor form');
    if (f && f.id === 'settings-form') settingsInput(e);
    else if (f && f.id === 'page-form') S.dirty = true;
  });

  $('#tree-filter').addEventListener('input', function (e) { S.filter = e.target.value; renderTree(); });

  /* =====================================================================
   *  Boot
   * =================================================================== */
  paintIcons(document);
  show('boot');
  db.auth.getSession().then(function (res) {
    if (!res.data || !res.data.session) return showLogin();
    return verifyAdmin().then(enterApp).catch(function () { showLogin(); });
  }).catch(function () { showLogin(); });
})();
