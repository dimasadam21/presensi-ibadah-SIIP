/**
 * ==============================================================================
 * PENGATUR URUTAN MENU DOCK NAVIGASI (ADMIN & SISWA) - S I I P
 * ==============================================================================
 * - Pengaturan urutan menu HANYA berada di Panel Admin -> Pengaturan.
 * - Admin dapat menggeser / memindahkan urutan menu baik untuk Menu Siswa maupun
 *   Menu Admin menggunakan Drag & Drop (Mouse / Sentuh) atau Tombol Pindah (⬆️ / ⬇️).
 * - Siswa otomatis mengikuti urutan menu yang telah diatur & disimpan oleh Admin.
 * ==============================================================================
 */

(function () {
  'use strict';

  var DEFAULT_SISWA_MENU = [
    { id: 'navAbsen', icon: '🕌', label: 'Absen' },
    { id: 'navPembelajaran', icon: '📚', label: 'Belajar' },
    { id: 'navTahsin', icon: '🤖', label: 'Tahsin' },
    { id: 'navRamadhan', icon: '🌙', label: 'Ramadhan' },
    { id: 'navQuran', icon: '📖', label: "Qur'an" },
    { id: 'navKiblat', icon: '🧭', label: 'Kiblat' },
    { id: 'navDzikir', icon: '📿', label: 'Dzikir' },
    { id: 'navDoa', icon: '🤲', label: 'Doa' },
    { id: 'navRiwayat', icon: '📋', label: 'Riwayat' },
    { id: 'navAkun', icon: '👤', label: 'Akun' },
    { id: 'navKeluarSiswa', icon: '🚪', label: 'Keluar' }
  ];

  var DEFAULT_ADMIN_MENU = [
    { id: 'navLaporan', icon: '📊', label: 'Laporan' },
    { id: 'navSiswa', icon: '👥', label: 'Data Siswa' },
    { id: 'navPembelajaranAdmin', icon: '📚', label: 'Pembelajaran' },
    { id: 'navTahsinAdmin', icon: '🤖', label: 'Tahsin SI IPIN' },
    { id: 'navDoaAdmin', icon: '🤲', label: 'Doa Harian' },
    { id: 'navRamadhanAdmin', icon: '🌙', label: 'Ramadhan' },
    { id: 'navRaporAdmin', icon: '📜', label: 'Cetak Rapor' },
    { id: 'navSetting', icon: '⚙️', label: 'Pengaturan' },
    { id: 'navSinkronAdmin', icon: '🔄', label: 'Sinkronkan' },
    { id: 'navKeluarAdmin', icon: '🚪', label: 'Keluar' }
  ];

  var MENU_ORDER_STATE = {
    activeTab: 'siswa', // 'siswa' | 'admin'
    siswaOrder: DEFAULT_SISWA_MENU.map(function (x) { return x.id; }),
    adminOrder: DEFAULT_ADMIN_MENU.map(function (x) { return x.id; }),
    dragSrcIndex: null,
    touchDragIdx: null,
    touchTargetIdx: null
  };

  function getMenuOrderParamKey(role) {
    var base = (role === 'admin') ? 'menu_order_admin' : 'menu_order_siswa';
    var sid = (typeof window.SEKOLAH_AKTIF_ID !== 'undefined' && window.SEKOLAH_AKTIF_ID) ? String(window.SEKOLAH_AKTIF_ID).trim() : '';
    if (!sid || sid === 'SCH_001') return base;
    return base + '_' + sid;
  }

  function storageGet(k) {
    try {
      if (typeof window.klonStorage !== 'undefined') return window.klonStorage.getItem(k);
      return localStorage.getItem('kloning_' + k);
    } catch (e) { return null; }
  }

  function storageSet(k, v) {
    try {
      if (typeof window.klonStorage !== 'undefined') window.klonStorage.setItem(k, v);
      else localStorage.setItem('kloning_' + k, v);
    } catch (e) { }
  }

  function getMenuCatalog(role) {
    return (role === 'admin') ? DEFAULT_ADMIN_MENU : DEFAULT_SISWA_MENU;
  }

  function normalizeOrderIds(rawIds, role) {
    var catalog = getMenuCatalog(role);
    var validMap = {};
    catalog.forEach(function (item) { validMap[item.id] = true; });

    var result = [];
    if (Array.isArray(rawIds)) {
      rawIds.forEach(function (id) {
        if (validMap[id] && result.indexOf(id) === -1) result.push(id);
      });
    }
    catalog.forEach(function (item) {
      if (result.indexOf(item.id) === -1) result.push(item.id);
    });
    return result;
  }

  function parseOrderValue(rawVal, role) {
    if (!rawVal) return getMenuCatalog(role).map(function (x) { return x.id; });
    try {
      var arr = (typeof rawVal === 'string') ? JSON.parse(rawVal) : rawVal;
      return normalizeOrderIds(arr, role);
    } catch (e) {
      return getMenuCatalog(role).map(function (x) { return x.id; });
    }
  }

  function findDockContainer(role) {
    if (role === 'siswa') return document.getElementById('studentDock');
    return document.querySelector('#adminView .bottom-nav');
  }

  function terapkanUrutanMenuDOM(role, orderIds) {
    var container = findDockContainer(role);
    if (!container) return;

    var normalized = normalizeOrderIds(orderIds, role);
    var existingChildren = Array.prototype.slice.call(container.children);
    var byId = {};

    existingChildren.forEach(function (el) {
      if (el.id) {
        byId[el.id] = el;
      } else {
        // Fallback jika tombol belum memiliki id
        var txt = (el.textContent || '').trim();
        if (role === 'siswa' && txt.indexOf('Keluar') !== -1) byId['navKeluarSiswa'] = el;
        if (role === 'admin' && txt.indexOf('Sinkronkan') !== -1) byId['navSinkronAdmin'] = el;
        if (role === 'admin' && txt.indexOf('Keluar') !== -1) byId['navKeluarAdmin'] = el;
      }
    });

    normalized.forEach(function (id) {
      if (byId[id]) {
        container.appendChild(byId[id]);
        delete byId[id];
      }
    });

    // Pastikan tombol tambahan lain (jika ada) tetap berada di akhir
    Object.keys(byId).forEach(function (remId) {
      if (byId[remId]) container.appendChild(byId[remId]);
    });
  }

  function muatUrutanMenuDariCacheDanTerapkan() {
    var sRaw = storageGet(getMenuOrderParamKey('siswa'));
    var aRaw = storageGet(getMenuOrderParamKey('admin'));
    MENU_ORDER_STATE.siswaOrder = parseOrderValue(sRaw, 'siswa');
    MENU_ORDER_STATE.adminOrder = parseOrderValue(aRaw, 'admin');
    terapkanUrutanMenuDOM('siswa', MENU_ORDER_STATE.siswaOrder);
    terapkanUrutanMenuDOM('admin', MENU_ORDER_STATE.adminOrder);
  }

  async function syncDanTerapkanUrutanMenu(pengMapOptional) {
    var sKey = getMenuOrderParamKey('siswa');
    var aKey = getMenuOrderParamKey('admin');

    var map = pengMapOptional || null;
    if (!map && typeof window.sbFetch === 'function') {
      try {
        var res = await window.sbFetch('pengaturan?parameter=in.(' + encodeURIComponent(sKey) + ',' + encodeURIComponent(aKey) + ')&select=parameter,nilai');
        var rows = await res.json();
        if (Array.isArray(rows)) {
          map = {};
          rows.forEach(function (r) { map[r.parameter] = r.nilai; });
        }
      } catch (e) {
        console.warn('[MenuOrder] Gagal sinkron urutan menu dari Supabase:', e);
      }
    }

    if (map) {
      if (map[sKey]) {
        storageSet(sKey, map[sKey]);
        MENU_ORDER_STATE.siswaOrder = parseOrderValue(map[sKey], 'siswa');
      }
      if (map[aKey]) {
        storageSet(aKey, map[aKey]);
        MENU_ORDER_STATE.adminOrder = parseOrderValue(map[aKey], 'admin');
      }
    } else {
      muatUrutanMenuDariCacheDanTerapkan();
      return;
    }

    terapkanUrutanMenuDOM('siswa', MENU_ORDER_STATE.siswaOrder);
    terapkanUrutanMenuDOM('admin', MENU_ORDER_STATE.adminOrder);

    if (document.getElementById('menuOrderEditorWrap')) {
      renderEditorUrutanMenuAdmin();
    }
  }

  // ============================================================================
  // UI PENGATURAN ADMIN (HANYA TAMPIL DI MENU PENGATURAN ADMIN)
  // ============================================================================
  function setTabEditorUrutanMenu(tab) {
    MENU_ORDER_STATE.activeTab = (tab === 'admin') ? 'admin' : 'siswa';
    renderEditorUrutanMenuAdmin();
  }

  function pindahPosisiMenuAdmin(role, index, delta) {
    var arr = (role === 'admin') ? MENU_ORDER_STATE.adminOrder.slice() : MENU_ORDER_STATE.siswaOrder.slice();
    var targetIdx = index + delta;
    if (targetIdx < 0 || targetIdx >= arr.length) return;
    var tmp = arr[index];
    arr[index] = arr[targetIdx];
    arr[targetIdx] = tmp;

    if (role === 'admin') MENU_ORDER_STATE.adminOrder = arr;
    else MENU_ORDER_STATE.siswaOrder = arr;

    renderEditorUrutanMenuAdmin();
  }

  function handleMenuDragStart(idx) {
    MENU_ORDER_STATE.dragSrcIndex = idx;
  }

  function handleMenuDragOver(e) {
    if (e && e.preventDefault) e.preventDefault();
    var row = e.currentTarget;
    if (row) row.style.borderColor = '#2563eb';
  }

  function handleMenuDragLeave(e) {
    var row = e.currentTarget;
    if (row) row.style.borderColor = '';
  }

  function handleMenuDrop(e, targetIdx) {
    if (e && e.preventDefault) e.preventDefault();
    var row = e.currentTarget;
    if (row) row.style.borderColor = '';

    var srcIdx = MENU_ORDER_STATE.dragSrcIndex;
    MENU_ORDER_STATE.dragSrcIndex = null;
    if (srcIdx === null || srcIdx === targetIdx) return;

    var role = MENU_ORDER_STATE.activeTab;
    var arr = (role === 'admin') ? MENU_ORDER_STATE.adminOrder.slice() : MENU_ORDER_STATE.siswaOrder.slice();
    var moved = arr.splice(srcIdx, 1)[0];
    arr.splice(targetIdx, 0, moved);

    if (role === 'admin') MENU_ORDER_STATE.adminOrder = arr;
    else MENU_ORDER_STATE.siswaOrder = arr;

    renderEditorUrutanMenuAdmin();
  }

  function handleMenuTouchStart(e, idx) {
    if (e && e.preventDefault) e.preventDefault();
    MENU_ORDER_STATE.touchDragIdx = idx;
    MENU_ORDER_STATE.touchTargetIdx = idx;
    var rows = document.querySelectorAll('.lms-menu-order-row');
    if (rows[idx]) rows[idx].style.background = 'rgba(37,99,235,0.08)';
  }

  function handleMenuTouchMove(e) {
    if (MENU_ORDER_STATE.touchDragIdx === null || !e.touches || !e.touches[0]) return;
    if (e.preventDefault) e.preventDefault();
    var y = e.touches[0].clientY;
    var rows = document.querySelectorAll('.lms-menu-order-row');
    var bestIdx = MENU_ORDER_STATE.touchDragIdx;
    rows.forEach(function (r, rIdx) {
      r.style.borderColor = '';
      var rect = r.getBoundingClientRect();
      if (y >= rect.top && y <= rect.bottom) {
        bestIdx = rIdx;
        r.style.borderColor = '#2563eb';
      }
    });
    MENU_ORDER_STATE.touchTargetIdx = bestIdx;
  }

  function handleMenuTouchEnd() {
    var srcIdx = MENU_ORDER_STATE.touchDragIdx;
    var dstIdx = MENU_ORDER_STATE.touchTargetIdx;
    MENU_ORDER_STATE.touchDragIdx = null;
    MENU_ORDER_STATE.touchTargetIdx = null;
    if (srcIdx === null || dstIdx === null || srcIdx === dstIdx) {
      renderEditorUrutanMenuAdmin();
      return;
    }
    var role = MENU_ORDER_STATE.activeTab;
    var arr = (role === 'admin') ? MENU_ORDER_STATE.adminOrder.slice() : MENU_ORDER_STATE.siswaOrder.slice();
    var moved = arr.splice(srcIdx, 1)[0];
    arr.splice(dstIdx, 0, moved);
    if (role === 'admin') MENU_ORDER_STATE.adminOrder = arr;
    else MENU_ORDER_STATE.siswaOrder = arr;
    renderEditorUrutanMenuAdmin();
  }

  function resetUrutanMenuDefaultAdmin() {
    var role = MENU_ORDER_STATE.activeTab;
    var label = role === 'admin' ? 'Menu Admin' : 'Menu Siswa';
    if (!confirm('Kembalikan urutan ' + label + ' ke posisi standar awal?')) return;

    if (role === 'admin') {
      MENU_ORDER_STATE.adminOrder = DEFAULT_ADMIN_MENU.map(function (x) { return x.id; });
    } else {
      MENU_ORDER_STATE.siswaOrder = DEFAULT_SISWA_MENU.map(function (x) { return x.id; });
    }
    renderEditorUrutanMenuAdmin();
    if (typeof window.toast === 'function') window.toast('Urutan ' + label + ' direset ke default. Klik "Simpan Urutan Menu" untuk menyimpan permanen.', 'ok');
  }

  async function simpanUrutanMenuKeCloud(btn) {
    var sKey = getMenuOrderParamKey('siswa');
    var aKey = getMenuOrderParamKey('admin');
    var sVal = JSON.stringify(MENU_ORDER_STATE.siswaOrder);
    var aVal = JSON.stringify(MENU_ORDER_STATE.adminOrder);

    var oldTxt = btn ? btn.innerHTML : '';
    if (btn) { btn.disabled = true; btn.innerHTML = '⏳ Menyimpan...'; }

    storageSet(sKey, sVal);
    storageSet(aKey, aVal);

    // Terapkan langsung di UI saat ini juga
    terapkanUrutanMenuDOM('siswa', MENU_ORDER_STATE.siswaOrder);
    terapkanUrutanMenuDOM('admin', MENU_ORDER_STATE.adminOrder);

    try {
      if (typeof window.sbFetch === 'function') {
        await window.sbFetch('pengaturan', {
          method: 'POST',
          headers: { 'Prefer': 'resolution=merge-duplicates' },
          body: JSON.stringify([
            { parameter: sKey, nilai: sVal, deskripsi: 'Urutan Menu Dock Siswa (Diatur Admin)' },
            { parameter: aKey, nilai: aVal, deskripsi: 'Urutan Menu Dock Admin' }
          ])
        });
        if (typeof window.SB_PENGATURAN_CACHE !== 'undefined' && window.SB_PENGATURAN_CACHE) {
          window.SB_PENGATURAN_CACHE[sKey] = sVal;
          window.SB_PENGATURAN_CACHE[aKey] = aVal;
        }
      }
      if (typeof window.toast === 'function') {
        window.toast('✅ Urutan Menu Siswa & Admin berhasil disimpan dan diterapkan!', 'ok');
      }
    } catch (err) {
      if (typeof window.toast === 'function') {
        window.toast('Tersimpan lokal, gagal sinkron cloud: ' + err.message, 'warn');
      }
    } finally {
      if (btn) { btn.disabled = false; btn.innerHTML = oldTxt; }
    }
  }

  function renderEditorUrutanMenuAdmin() {
    var wrap = document.getElementById('menuOrderEditorWrap');
    if (!wrap) return;

    var role = MENU_ORDER_STATE.activeTab;
    var orderIds = (role === 'admin') ? MENU_ORDER_STATE.adminOrder : MENU_ORDER_STATE.siswaOrder;
    var catalog = getMenuCatalog(role);
    var mapInfo = {};
    catalog.forEach(function (c) { mapInfo[c.id] = c; });

    var h =
      '<div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:12px;">' +
        '<button type="button" class="btn btn-sm ' + (role === 'siswa' ? 'btn-admin' : 'btn-outline') + '" onclick="setTabEditorUrutanMenu(\'siswa\')" style="font-weight:700;">' +
          '👨‍🎓 Urutan Menu Siswa (' + MENU_ORDER_STATE.siswaOrder.length + ')' +
        '</button>' +
        '<button type="button" class="btn btn-sm ' + (role === 'admin' ? 'btn-admin' : 'btn-outline') + '" onclick="setTabEditorUrutanMenu(\'admin\')" style="font-weight:700;">' +
          '🛡️ Urutan Menu Admin (' + MENU_ORDER_STATE.adminOrder.length + ')' +
        '</button>' +
      '</div>';

    // Pratinjau Dock Langsung
    h += '<div style="margin-bottom:12px;">' +
      '<div style="font-size:11px;font-weight:700;color:var(--muted);margin-bottom:5px;">👁️ PRATINJAU DOCK ' + (role === 'admin' ? 'ADMIN' : 'SISWA') + ' (Kiri ➔ Kanan):</div>' +
      '<div style="background:#08121e;border:1.5px solid rgba(16,185,129,0.35);border-radius:999px;padding:7px 14px;display:flex;gap:12px;overflow-x:auto;align-items:center;">';

    orderIds.forEach(function (id, idx) {
      var info = mapInfo[id];
      if (!info) return;
      h += '<div style="display:flex;flex-direction:column;align-items:center;min-width:44px;flex-shrink:0;color:' + (idx === 0 ? '#34d399' : '#cbd5e1') + ';">' +
        '<span style="font-size:16px;line-height:1.1;">' + info.icon + '</span>' +
        '<span style="font-size:9.5px;font-weight:700;margin-top:2px;white-space:nowrap;">' + info.label + '</span>' +
      '</div>';
    });
    h += '</div></div>';

    // List Item Draggable + Up/Down Buttons
    h += '<div style="display:flex;flex-direction:column;gap:7px;margin-bottom:14px;">';
    orderIds.forEach(function (id, idx) {
      var info = mapInfo[id];
      if (!info) return;
      var isFirst = (idx === 0);
      var isLast = (idx === orderIds.length - 1);

      h += '<div class="lms-menu-order-row" draggable="true" ' +
        'ondragstart="handleMenuDragStart(' + idx + ')" ' +
        'ondragover="handleMenuDragOver(event)" ' +
        'ondragleave="handleMenuDragLeave(event)" ' +
        'ondrop="handleMenuDrop(event, ' + idx + ')" ' +
        'style="display:flex;align-items:center;justify-content:space-between;gap:10px;background:var(--bg);border:1.5px solid var(--border);border-radius:11px;padding:8px 12px;cursor:grab;user-select:none;transition:border-color 0.15s ease;">' +
        '<div style="display:flex;align-items:center;gap:10px;">' +
          '<span ontouchstart="handleMenuTouchStart(event, ' + idx + ')" ontouchmove="handleMenuTouchMove(event)" ontouchend="handleMenuTouchEnd()" style="color:var(--muted);font-size:18px;cursor:grab;padding:2px 6px;touch-action:none;" title="Seret untuk memindah">☰</span>' +
          '<span style="width:22px;height:22px;border-radius:6px;background:rgba(37,99,235,0.12);color:#2563eb;font-size:11px;font-weight:800;display:flex;align-items:center;justify-content:center;">' + (idx + 1) + '</span>' +
          '<span style="font-size:18px;">' + info.icon + '</span>' +
          '<span style="font-weight:700;font-size:13px;color:var(--text);">' + info.label + '</span>' +
        '</div>' +
        '<div style="display:flex;gap:5px;">' +
          '<button type="button" class="btn btn-outline btn-sm" ' + (isFirst ? 'disabled ' : '') +
            'onclick="pindahPosisiMenuAdmin(\'' + role + '\', ' + idx + ', -1)" ' +
            'title="Geser ke kiri / atas" style="padding:4px 9px;font-size:12px;">⬆️</button>' +
          '<button type="button" class="btn btn-outline btn-sm" ' + (isLast ? 'disabled ' : '') +
            'onclick="pindahPosisiMenuAdmin(\'' + role + '\', ' + idx + ', 1)" ' +
            'title="Geser ke kanan / bawah" style="padding:4px 9px;font-size:12px;">⬇️</button>' +
        '</div>' +
      '</div>';
    });
    h += '</div>';

    h += '<div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;padding-top:10px;border-top:1px solid var(--border);">' +
      '<button type="button" class="btn btn-outline btn-sm" onclick="resetUrutanMenuDefaultAdmin()">🔄 Reset Default</button>' +
      '<button type="button" class="btn btn-admin btn-sm" onclick="simpanUrutanMenuKeCloud(this)" style="padding:8px 18px;font-weight:800;">💾 Simpan & Terapkan Urutan Menu</button>' +
    '</div>';

    wrap.innerHTML = h;
  }

  // Terapkan seketika saat DOM siap
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', function () {
      muatUrutanMenuDariCacheDanTerapkan();
      syncDanTerapkanUrutanMenu();
    });
  } else {
    muatUrutanMenuDariCacheDanTerapkan();
    syncDanTerapkanUrutanMenu();
  }

  // Expose APIs ke window
  window.MENU_ORDER_STATE = MENU_ORDER_STATE;
  window.terapkanUrutanMenuDOM = terapkanUrutanMenuDOM;
  window.syncDanTerapkanUrutanMenu = syncDanTerapkanUrutanMenu;
  window.renderEditorUrutanMenuAdmin = renderEditorUrutanMenuAdmin;
  window.setTabEditorUrutanMenu = setTabEditorUrutanMenu;
  window.pindahPosisiMenuAdmin = pindahPosisiMenuAdmin;
  window.handleMenuDragStart = handleMenuDragStart;
  window.handleMenuDragOver = handleMenuDragOver;
  window.handleMenuDragLeave = handleMenuDragLeave;
  window.handleMenuDrop = handleMenuDrop;
  window.handleMenuTouchStart = handleMenuTouchStart;
  window.handleMenuTouchMove = handleMenuTouchMove;
  window.handleMenuTouchEnd = handleMenuTouchEnd;
  window.resetUrutanMenuDefaultAdmin = resetUrutanMenuDefaultAdmin;
  window.simpanUrutanMenuKeCloud = simpanUrutanMenuKeCloud;
})();
