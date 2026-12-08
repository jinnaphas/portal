/* =========================================================================
 *  Precise Portal — store.js  (ใช้ร่วมกันระหว่างหน้า Portal และหน้า Admin)
 *  เชื่อมต่อ Supabase · โหลดหน้า/Block · URL ไฟล์ · ชนิดไฟล์
 * ========================================================================= */
(function () {
  'use strict';

  var B = window.PORTAL_BACKEND || {};
  var publicClient = null;

  function client(opts) {
    if (!window.supabase || !window.supabase.createClient) throw new Error('supabase-js not loaded');
    return window.supabase.createClient(B.url, B.key, opts);
  }

  /** Client สำหรับผู้เข้าชมทั่วไป (ไม่ใช้ session ของ Admin แม้จะล็อกอินค้างไว้ในเบราว์เซอร์เดียวกัน) */
  function getPublicClient() {
    if (!publicClient) {
      publicClient = client({
        auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false, storageKey: 'precise-portal-public' }
      });
    }
    return publicClient;
  }

  /** Client สำหรับหน้า Admin (จำการเข้าสู่ระบบไว้ในเบราว์เซอร์) */
  function getAdminClient() {
    return client({
      auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false, storageKey: 'precise-portal-admin' }
    });
  }

  function check(res) {
    if (res.error) throw res.error;
    return res.data;
  }

  /** โหลดเนื้อหาทั้งหมดที่ผู้ใช้คนนี้มีสิทธิ์เห็น */
  function loadAll(db) {
    return Promise.all([
      db.from('pages').select('*').order('sort_order').order('title'),
      db.from('blocks').select('*').order('sort_order').order('created_at'),
      db.from('site_settings').select('data').eq('id', 1).maybeSingle()
    ]).then(function (r) {
      return {
        pages: check(r[0]) || [],
        blocks: check(r[1]) || [],
        settings: (check(r[2]) || {}).data || {}
      };
    });
  }

  function fileUrl(path, downloadName) {
    if (!path) return '';
    var enc = String(path).split('/').map(encodeURIComponent).join('/');
    var url = B.url + '/storage/v1/object/public/' + encodeURIComponent(B.bucket) + '/' + enc;
    if (downloadName) url += '?download=' + encodeURIComponent(downloadName);
    return url;
  }

  var KIND_LABEL = { pdf: 'PDF', doc: 'DOC', xls: 'XLS', ppt: 'PPT', img: 'IMG', zip: 'ZIP', txt: 'TXT', link: 'LINK' };

  /** ชนิดของไฟล์จากชื่อไฟล์ / MIME / URL */
  function fileKind(nameOrUrl, mime) {
    var m = String(mime || '').toLowerCase();
    var n = String(nameOrUrl || '').toLowerCase().split(/[?#]/)[0];
    var ext = (n.match(/\.([a-z0-9]{2,5})$/) || [])[1] || '';
    if (m === 'application/pdf' || ext === 'pdf') return 'pdf';
    if (/^image\//.test(m) || /^(png|jpe?g|gif|webp|svg)$/.test(ext)) return 'img';
    if (/word/.test(m) || /^docx?$/.test(ext)) return 'doc';
    if (/excel|spreadsheet|csv/.test(m) || /^(xlsx?|csv)$/.test(ext)) return 'xls';
    if (/powerpoint|presentation/.test(m) || /^pptx?$/.test(ext)) return 'ppt';
    if (/zip/.test(m) || ext === 'zip') return 'zip';
    if (/^text\//.test(m) || ext === 'txt') return 'txt';
    return 'link';
  }

  function fmtSize(bytes) {
    var n = Number(bytes || 0);
    if (!n) return '';
    if (n < 1024) return n + ' B';
    if (n < 1024 * 1024) return (n / 1024).toFixed(n < 10240 ? 1 : 0) + ' KB';
    return (n / 1024 / 1024).toFixed(1) + ' MB';
  }

  /** รายการ (item) ที่เป็นไฟล์อัปโหลด หรือมีรูปปก — ใช้ตอนลบไฟล์ที่ไม่ใช้แล้ว */
  function filesOfBlock(b) {
    var out = [];
    (Array.isArray(b && b.items) ? b.items : []).forEach(function (it) {
      if (it && it.file && it.file.path) out.push(it.file.path);
      if (it && it.image && it.image.path) out.push(it.image.path);
    });
    var s = (b && b.settings) || {};
    if (s.image && s.image.path) out.push(s.image.path);
    return out;
  }

  window.PortalStore = {
    backend: B,
    publicClient: getPublicClient,
    adminClient: getAdminClient,
    loadAll: loadAll,
    fileUrl: fileUrl,
    fileKind: fileKind,
    kindLabel: function (k) { return KIND_LABEL[k] || 'FILE'; },
    fmtSize: fmtSize,
    filesOfBlock: filesOfBlock,
    ITEM_TEMPLATES: ['links', 'documents', 'gallery', 'cards']
  };
})();
