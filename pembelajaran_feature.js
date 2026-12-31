/**
 * ==============================================================================
 * MODUL PEMBELAJARAN TERPADU - S I I P (Sistem Informasi Ibadah Pelajar)
 * ==============================================================================
 * Fitur Menu Admin:
 * 1. Agenda & Materi Utama Hari Ini (Target yang dipelajari hari itu)
 * 2. RPP / Modul Ajar (CRUD + Pratinjau & Cetak A4)
 * 3. Materi Pembelajaran (Teks, Gambar, PDF, Video/Link + Tracking Baca Siswa)
 * 4. Tugas & Penilaian Tugas Siswa (CRUD Tugas + Koreksi, Nilai, Feedback + Export Excel)
 * 5. Tes / Ulangan Harian & Penilaian Tes (Bank Soal PG & Esai + Import Cepat + Auto-Grading PG + Koreksi Esai + Export Excel)
 *
 * Fitur Menu Siswa:
 * 1. Materi & Target Utama Hari Ini (Tampil menonjol di Beranda & Menu Belajar)
 * 2. Pengumpulan Tugas (Jawab teks + upload file bukti + lihat Nilai & Feedback Guru)
 * 3. Ulangan Harian Interaktif (Timer hitung mundur, PG & Esai, Auto-Submit, Hasil Nilai)
 * ==============================================================================
 */

(function () {
  'use strict';

  // ============================================================================
  // 1. STATE & KONFIGURASI
  // ============================================================================
  var LMS_STATE = {
    activePrefix: '',
    loaded: false,
    loading: false,
    utama: [],
    rpp: [],
    materi: [],
    tugas: [],
    tes: [],
    studentSub: null,       // milik siswa yang login saat ini
    allStudentSubs: {},     // map nis -> sub (untuk panel Admin)
    allStudents: []         // daftar siswa aktif (untuk cek belum kumpul / per kelas)
  };

  var ADMIN_LMS_TAB = 'utama'; // 'utama' | 'rpp' | 'materi' | 'tugas' | 'tes'
  var ADMIN_TUGAS_VIEW = 'list'; // 'list' | 'nilai'
  var ADMIN_SELECTED_TUGAS_ID = '';
  var ADMIN_TES_VIEW = 'list'; // 'list' | 'soal' | 'nilai'
  var ADMIN_SELECTED_TES_ID = '';

  var SISWA_LMS_TAB = 'materi'; // 'materi' | 'tugas' | 'ulangan'

  // State Ujian Siswa Berjalan
  var ACTIVE_EXAM = {
    tes: null,
    questions: [],
    currentIndex: 0,
    answers: {},
    timerId: null,
    secondsLeft: 0,
    startedAt: ''
  };

  var LMS_TEMP_FILE = null; // { name, type, mime, blob, dataUrl }

  // ============================================================================
  // 2. HELPERS UMUM & SINKRONISASI CLOUD (SUPABASE PENGATURAN + STORAGE)
  // ============================================================================
  function getLmsPrefix() {
    var sid = (typeof window.SEKOLAH_AKTIF_ID !== 'undefined' && window.SEKOLAH_AKTIF_ID) ? String(window.SEKOLAH_AKTIF_ID).trim() : '';
    if (!sid || sid === 'SCH_001') return 'lms_';
    return 'lms_' + sid + '_';
  }

  function lmsTodayStr() {
    if (typeof window.hariIniStr === 'function') return window.hariIniStr();
    var d = new Date();
    var y = d.getFullYear(), m = ('0' + (d.getMonth() + 1)).slice(-2), day = ('0' + d.getDate()).slice(-2);
    return y + '-' + m + '-' + day;
  }

  function lmsEsc(str) {
    if (str === null || str === undefined) return '';
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function lmsToast(msg, type) {
    if (typeof window.toast === 'function') {
      window.toast(msg, type || 'ok');
    } else {
      alert(msg);
    }
  }

  function lmsUid(prefix) {
    return (prefix || 'LMS') + '_' + Date.now() + '_' + Math.floor(Math.random() * 9000 + 1000);
  }

  function lmsStorageGet(key) {
    try {
      if (typeof window.klonStorage !== 'undefined') return window.klonStorage.getItem(key);
      return localStorage.getItem('kloning_' + key);
    } catch (e) { return null; }
  }

  function lmsStorageSet(key, val) {
    try {
      if (typeof window.klonStorage !== 'undefined') window.klonStorage.setItem(key, val);
      else localStorage.setItem('kloning_' + key, val);
    } catch (e) { }
  }

  function kelasMatches(targetKelas, studentKelas) {
    var t = String(targetKelas || '').trim();
    if (!t || t.toLowerCase() === 'semua' || t.toLowerCase() === 'semua kelas') return true;
    var sk = String(studentKelas || '').trim().toLowerCase();
    if (!sk) return false;
    var parts = t.split(',');
    for (var i = 0; i < parts.length; i++) {
      if (parts[i].trim().toLowerCase() === sk) return true;
    }
    return false;
  }

  function getDaftarKelasTersedia() {
    var kSet = {};
    var listSiswa = (typeof window.SISWA_ADMIN !== 'undefined' && Array.isArray(window.SISWA_ADMIN) && window.SISWA_ADMIN.length)
      ? window.SISWA_ADMIN
      : LMS_STATE.allStudents;
    if (Array.isArray(listSiswa)) {
      listSiswa.forEach(function (s) {
        if (s.kelas && String(s.kelas).trim()) kSet[String(s.kelas).trim()] = true;
      });
    }
    if (typeof window.LAPORAN_HARIAN !== 'undefined' && window.LAPORAN_HARIAN && Array.isArray(window.LAPORAN_HARIAN.daftarKelas)) {
      window.LAPORAN_HARIAN.daftarKelas.forEach(function (k) {
        if (k && String(k).trim()) kSet[String(k).trim()] = true;
      });
    }
    return Object.keys(kSet).sort();
  }

  function buatSelectKelasHtml(id, currentVal, includeAll) {
    var list = getDaftarKelasTersedia();
    var h = '<select id="' + id + '">';
    if (includeAll !== false) {
      h += '<option value="Semua Kelas"' + (!currentVal || currentVal === 'Semua Kelas' ? ' selected' : '') + '>🌟 Semua Kelas</option>';
    } else {
      h += '<option value="">-- Pilih Kelas --</option>';
    }
    list.forEach(function (k) {
      h += '<option value="' + lmsEsc(k) + '"' + (currentVal === k ? ' selected' : '') + '>' + lmsEsc(k) + '</option>';
    });
    if (currentVal && currentVal !== 'Semua Kelas' && list.indexOf(currentVal) === -1) {
      h += '<option value="' + lmsEsc(currentVal) + '" selected>' + lmsEsc(currentVal) + '</option>';
    }
    h += '</select>';
    return h;
  }

  async function lmsSaveKeyToCloud(subKey, dataObj, deskripsi) {
    var fullKey = getLmsPrefix() + subKey;
    var jsonStr = JSON.stringify(dataObj);
    lmsStorageSet(fullKey, jsonStr);
    if (typeof window.sbFetch === 'function') {
      try {
        await window.sbFetch('pengaturan', {
          method: 'POST',
          headers: { 'Prefer': 'resolution=merge-duplicates' },
          body: JSON.stringify({
            parameter: fullKey,
            nilai: jsonStr,
            deskripsi: deskripsi || 'Data Pembelajaran SIIP'
          })
        });
        return true;
      } catch (e) {
        console.warn('[LMS] Gagal simpan ke Supabase (' + fullKey + '):', e);
        return false;
      }
    }
    return false;
  }

  async function lmsLoadAllMasterData(forceRefresh) {
    if (LMS_STATE.loading && !forceRefresh) return;
    LMS_STATE.loading = true;
    var prefix = getLmsPrefix();
    if (LMS_STATE.activePrefix !== prefix) {
      LMS_STATE.activePrefix = prefix;
      LMS_STATE.utama = [];
      LMS_STATE.rpp = [];
      LMS_STATE.materi = [];
      LMS_STATE.tugas = [];
      LMS_STATE.tes = [];
      LMS_STATE.allStudentSubs = {};
      LMS_STATE.studentSub = null;
      LMS_STATE.loaded = false;
    }

    // Muat dari cache lokal terlebih dahulu agar UI instan
    ['utama', 'rpp', 'materi', 'tugas', 'tes'].forEach(function (k) {
      var raw = lmsStorageGet(prefix + k);
      if (raw) {
        try {
          var parsed = JSON.parse(raw);
          if (Array.isArray(parsed)) LMS_STATE[k] = parsed;
        } catch (e) { }
      }
    });

    if (typeof window.sbFetch === 'function') {
      try {
        var keys = ['utama', 'rpp', 'materi', 'tugas', 'tes'].map(function (k) { return prefix + k; });
        var query = 'pengaturan?parameter=in.(' + keys.map(encodeURIComponent).join(',') + ')&select=parameter,nilai';
        var res = await window.sbFetch(query);
        var rows = await res.json();
        if (Array.isArray(rows)) {
          rows.forEach(function (r) {
            var shortKey = r.parameter.replace(prefix, '');
            if (['utama', 'rpp', 'materi', 'tugas', 'tes'].indexOf(shortKey) !== -1 && r.nilai) {
              try {
                var arr = JSON.parse(r.nilai);
                if (Array.isArray(arr)) {
                  LMS_STATE[shortKey] = arr;
                  lmsStorageSet(prefix + shortKey, r.nilai);
                }
              } catch (e) { }
            }
          });
        }
      } catch (err) {
        console.warn('[LMS] Gagal memuat master dari Supabase:', err);
      }
    }

    LMS_STATE.loaded = true;
    LMS_STATE.loading = false;
  }

  function createEmptyStudentSub(nis, nama, kelas) {
    return {
      nis: String(nis || ''),
      nama: String(nama || ''),
      kelas: String(kelas || ''),
      readMateriIds: [],
      tugasSub: {},
      tesSub: {},
      updatedAt: new Date().toISOString()
    };
  }

  async function lmsLoadStudentSub(nis, nama, kelas) {
    if (!nis) return createEmptyStudentSub('', '', '');
    var prefix = getLmsPrefix();
    var fullKey = prefix + 'stu_' + String(nis).trim();
    var sub = createEmptyStudentSub(nis, nama, kelas);

    var localRaw = lmsStorageGet(fullKey);
    if (localRaw) {
      try {
        var lp = JSON.parse(localRaw);
        if (lp && typeof lp === 'object') sub = Object.assign(sub, lp);
      } catch (e) { }
    }

    if (typeof window.sbFetch === 'function') {
      try {
        var res = await window.sbFetch('pengaturan?parameter=eq.' + encodeURIComponent(fullKey) + '&select=nilai&limit=1');
        var rows = await res.json();
        if (Array.isArray(rows) && rows.length && rows[0].nilai) {
          var cp = JSON.parse(rows[0].nilai);
          if (cp && typeof cp === 'object') {
            sub = Object.assign(sub, cp);
            lmsStorageSet(fullKey, JSON.stringify(sub));
          }
        }
      } catch (e) {
        console.warn('[LMS] Gagal memuat data siswa:', e);
      }
    }

    if (nama) sub.nama = nama;
    if (kelas) sub.kelas = kelas;
    if (!Array.isArray(sub.readMateriIds)) sub.readMateriIds = [];
    if (!sub.tugasSub || typeof sub.tugasSub !== 'object') sub.tugasSub = {};
    if (!sub.tesSub || typeof sub.tesSub !== 'object') sub.tesSub = {};

    LMS_STATE.studentSub = sub;
    LMS_STATE.allStudentSubs[String(nis)] = sub;
    return sub;
  }

  async function lmsSaveStudentSub(nis, updaterFn) {
    var prefix = getLmsPrefix();
    var fullKey = prefix + 'stu_' + String(nis).trim();
    var current = LMS_STATE.allStudentSubs[String(nis)] || LMS_STATE.studentSub || createEmptyStudentSub(nis, '', '');

    // Tarik versi terbaru dari cloud agar tidak menimpa nilai/perubahan lain
    if (typeof window.sbFetch === 'function') {
      try {
        var res = await window.sbFetch('pengaturan?parameter=eq.' + encodeURIComponent(fullKey) + '&select=nilai&limit=1');
        var rows = await res.json();
        if (Array.isArray(rows) && rows.length && rows[0].nilai) {
          var cloudObj = JSON.parse(rows[0].nilai);
          if (cloudObj && typeof cloudObj === 'object') {
            current = Object.assign(createEmptyStudentSub(nis, current.nama, current.kelas), cloudObj);
          }
        }
      } catch (e) { }
    }

    var updated = updaterFn(current) || current;
    updated.updatedAt = new Date().toISOString();

    LMS_STATE.allStudentSubs[String(nis)] = updated;
    if (typeof window.SISWA !== 'undefined' && window.SISWA && String(window.SISWA.nis) === String(nis)) {
      LMS_STATE.studentSub = updated;
    }
    lmsStorageSet(fullKey, JSON.stringify(updated));

    if (typeof window.sbFetch === 'function') {
      await window.sbFetch('pengaturan', {
        method: 'POST',
        headers: { 'Prefer': 'resolution=merge-duplicates' },
        body: JSON.stringify({
          parameter: fullKey,
          nilai: JSON.stringify(updated),
          deskripsi: 'Pembelajaran Siswa NIS ' + nis
        })
      });
    }
    return updated;
  }

  async function lmsLoadAllStudentSubsForAdmin() {
    var prefix = getLmsPrefix();
    if (typeof window.sbFetch === 'function') {
      try {
        var res = await window.sbFetch('pengaturan?parameter=like.' + encodeURIComponent(prefix + 'stu_*') + '&select=parameter,nilai');
        var rows = await res.json();
        if (Array.isArray(rows)) {
          rows.forEach(function (r) {
            var nis = r.parameter.replace(prefix + 'stu_', '');
            if (nis && r.nilai) {
              try {
                var parsed = JSON.parse(r.nilai);
                if (parsed) LMS_STATE.allStudentSubs[nis] = parsed;
              } catch (e) { }
            }
          });
        }
      } catch (e) {
        console.warn('[LMS] Gagal menarik semua submission siswa:', e);
      }
    }

    // Pastikan daftar siswa juga terisi
    if (typeof window.SISWA_ADMIN !== 'undefined' && Array.isArray(window.SISWA_ADMIN) && window.SISWA_ADMIN.length) {
      LMS_STATE.allStudents = window.SISWA_ADMIN;
    } else if (typeof window.sbFetchAll === 'function' && !LMS_STATE.allStudents.length) {
      try {
        var sRows = await window.sbFetchAll('siswa?status=eq.Aktif&order=kelas.asc,nama.asc');
        if (Array.isArray(sRows)) LMS_STATE.allStudents = sRows;
      } catch (e) { }
    }
  }

  // ============================================================================
  // 3. PENANGANAN UPLOAD FILE (GAMBAR / PDF / DOKUMEN)
  // ============================================================================
  function kompresGambarLms(file, maxDim, quality) {
    return new Promise(function (resolve, reject) {
      var reader = new FileReader();
      reader.onerror = reject;
      reader.onload = function (e) {
        var img = new Image();
        img.onerror = reject;
        img.onload = function () {
          var w = img.width, h = img.height;
          if (w > maxDim || h > maxDim) {
            if (w > h) { h = Math.round((h * maxDim) / w); w = maxDim; }
            else { w = Math.round((w * maxDim) / h); h = maxDim; }
          }
          var canvas = document.createElement('canvas');
          canvas.width = w; canvas.height = h;
          canvas.getContext('2d').drawImage(img, 0, 0, w, h);
          var dataUrl = canvas.toDataURL('image/jpeg', quality || 0.8);
          canvas.toBlob(function (blob) {
            resolve({ blob: blob, dataUrl: dataUrl });
          }, 'image/jpeg', quality || 0.8);
        };
        img.src = e.target.result;
      };
      reader.readAsDataURL(file);
    });
  }

  function fileToDataUrl(file) {
    return new Promise(function (resolve, reject) {
      var r = new FileReader();
      r.onerror = reject;
      r.onload = function (e) { resolve(e.target.result); };
      r.readAsDataURL(file);
    });
  }

  async function prosesFileDipilihLms(fileInput, previewElId) {
    var file = fileInput && fileInput.files && fileInput.files[0];
    LMS_TEMP_FILE = null;
    var prev = document.getElementById(previewElId);
    if (!file) {
      if (prev) prev.innerHTML = '';
      return null;
    }

    if (file.size > 10 * 1024 * 1024) {
      lmsToast('Ukuran file terlalu besar (maksimal 10 MB).', 'err');
      fileInput.value = '';
      return null;
    }

    var isImg = file.type && file.type.indexOf('image/') === 0;
    if (isImg) {
      var comp = await kompresGambarLms(file, 1280, 0.82);
      LMS_TEMP_FILE = {
        name: file.name,
        type: 'image',
        mime: 'image/jpeg',
        blob: comp.blob,
        dataUrl: comp.dataUrl
      };
      if (prev) {
        prev.innerHTML = '<div style="margin-top:6px;display:flex;align-items:center;gap:8px;background:#f0fdf4;padding:6px 10px;border-radius:8px;border:1px solid #bbf7d0;">' +
          '<img src="' + comp.dataUrl + '" style="width:42px;height:42px;object-fit:cover;border-radius:6px;">' +
          '<div style="font-size:11.5px;color:#065f46;font-weight:700;">🖼️ ' + lmsEsc(file.name) + ' (siap unggah)</div></div>';
      }
    } else {
      var dUrl = file.size <= 2 * 1024 * 1024 ? await fileToDataUrl(file) : '';
      LMS_TEMP_FILE = {
        name: file.name,
        type: file.type === 'application/pdf' ? 'pdf' : 'doc',
        mime: file.type || 'application/octet-stream',
        blob: file,
        dataUrl: dUrl
      };
      if (prev) {
        prev.innerHTML = '<div style="margin-top:6px;background:#eff6ff;padding:7px 10px;border-radius:8px;border:1px solid #bfdbfe;font-size:11.5px;color:#1e40af;font-weight:700;">' +
          '📎 ' + lmsEsc(file.name) + ' (' + Math.max(1, Math.round(file.size / 1024)) + ' KB) siap diunggah</div>';
      }
    }
    return LMS_TEMP_FILE;
  }

  async function uploadFileLmsKeCloud(tempFile, folderTag) {
    if (!tempFile) return { url: '', name: '' };
    var sbUrl = typeof window.SUPABASE_URL !== 'undefined' ? window.SUPABASE_URL : '';
    var sbKey = typeof window.SUPABASE_ANON_KEY !== 'undefined' ? window.SUPABASE_ANON_KEY : '';
    var bucket = typeof window.SUPABASE_STORAGE_BUCKET !== 'undefined' ? window.SUPABASE_STORAGE_BUCKET : 'foto_absen';

    var cleanName = String(tempFile.name || 'file').replace(/[^a-zA-Z0-9._-]/g, '_');
    var objectPath = 'lms/' + (folderTag || 'file') + '_' + Date.now() + '_' + cleanName;

    if (sbUrl && sbKey) {
      var candidates = [bucket];
      if (bucket !== 'foto_absen') candidates.push('foto_absen');
      for (var i = 0; i < candidates.length; i++) {
        var b = candidates[i];
        try {
          var res = await fetch(sbUrl + '/storage/v1/object/' + b + '/' + objectPath, {
            method: 'POST',
            headers: {
              'apikey': sbKey,
              'Authorization': 'Bearer ' + sbKey,
              'Content-Type': tempFile.mime || 'application/octet-stream'
            },
            body: tempFile.blob
          });
          if (res.ok) {
            return {
              url: sbUrl + '/storage/v1/object/public/' + b + '/' + objectPath,
              name: tempFile.name
            };
          }
        } catch (e) { }
      }
    }

    // Fallback dataUrl jika bucket menolak tipe file atau offline
    if (tempFile.dataUrl) {
      return { url: tempFile.dataUrl, name: tempFile.name };
    }
    throw new Error('Gagal mengunggah file ke server penyimpanan.');
  }

  // ============================================================================
  // 4. BANNER DASHBOARD SISWA (PEMBELAJARAN HARI INI)
  // ============================================================================
  async function updateBannerPembelajaranSiswa() {
    var box = document.getElementById('bannerPembelajaranSiswa');
    if (!box) return;

    await lmsLoadAllMasterData(false);
    var sk = (typeof window.SISWA !== 'undefined' && window.SISWA && window.SISWA.kelas) ? window.SISWA.kelas : '';
    var nis = (typeof window.SISWA !== 'undefined' && window.SISWA && window.SISWA.nis) ? window.SISWA.nis : '';
    if (nis) await lmsLoadStudentSub(nis, window.SISWA.nama, sk);

    var today = lmsTodayStr();
    var utamaHariIni = LMS_STATE.utama.filter(function (u) {
      return u.status !== 'Draft' && u.tanggal === today && kelasMatches(u.kelas, sk);
    });
    var tugasAktif = LMS_STATE.tugas.filter(function (t) {
      return t.status !== 'Ditutup' && kelasMatches(t.kelas, sk);
    });
    var tesAktif = LMS_STATE.tes.filter(function (t) {
      return t.status === 'Aktif' && kelasMatches(t.kelas, sk);
    });

    var belumTugas = 0;
    var sub = LMS_STATE.studentSub || { tugasSub: {}, tesSub: {} };
    tugasAktif.forEach(function (t) {
      if (!sub.tugasSub[t.id]) belumTugas++;
    });
    var belumTes = 0;
    tesAktif.forEach(function (t) {
      if (!sub.tesSub[t.id]) belumTes++;
    });

    var titleEl = document.getElementById('lmsBannerTitle');
    var descEl = document.getElementById('lmsBannerDesc');
    var pillsEl = document.getElementById('lmsBannerPills');

    if (utamaHariIni.length > 0) {
      var u0 = utamaHariIni[0];
      if (titleEl) titleEl.textContent = u0.judul;
      if (descEl) descEl.textContent = (u0.mapel ? u0.mapel + ' • ' : '') + (u0.tujuan || 'Ketuk untuk buka materi, tugas, & ulangan harian.');
    } else {
      if (titleEl) titleEl.textContent = 'Materi, Tugas & Ulangan Harian';
      if (descEl) descEl.textContent = 'Akses materi pelajaran, kumpulkan tugas, dan kerjakan ulangan harian.';
    }

    if (pillsEl) {
      var ph = '<span class="lms-tag lms-tag-blue">📖 ' + LMS_STATE.materi.filter(function (m) { return kelasMatches(m.kelas, sk); }).length + ' Materi</span>';
      if (belumTugas > 0) {
        ph += '<span class="lms-tag lms-tag-amber">📝 ' + belumTugas + ' Tugas Belum</span>';
      } else {
        ph += '<span class="lms-tag lms-tag-green">📝 ' + tugasAktif.length + ' Tugas</span>';
      }
      if (belumTes > 0) {
        ph += '<span class="lms-tag lms-tag-red">🎯 ' + belumTes + ' Ulangan Aktif</span>';
      } else {
        ph += '<span class="lms-tag lms-tag-purple">🎯 ' + tesAktif.length + ' Ulangan</span>';
      }
      pillsEl.innerHTML = ph;
    }
  }

  // ============================================================================
  // 5. MODAL PEMBELAJARAN SISWA (MATERI, PENGUMPULAN TUGAS & ULANGAN HARIAN)
  // ============================================================================
  function buatElemenModalPembelajaranSiswa() {
    if (document.getElementById('modalPembelajaranSiswa')) return;

    var m = document.createElement('div');
    m.id = 'modalPembelajaranSiswa';
    m.className = 'lms-modal hidden';
    m.innerHTML =
      '<div class="lms-modal-backdrop" onclick="tutupModalPembelajaran()"></div>' +
      '<div class="lms-modal-box">' +
        '<div class="lms-appbar">' +
          '<div class="lms-appbar-info">' +
            '<div class="lms-appbar-icon">📚</div>' +
            '<div>' +
              '<h3 class="lms-appbar-title">Pembelajaran Siswa</h3>' +
              '<p class="lms-appbar-sub" id="lmsSiswaSubHeader">Materi, Pengumpulan Tugas & Ulangan Harian</p>' +
            '</div>' +
          '</div>' +
          '<button type="button" class="lms-close-btn" onclick="tutupModalPembelajaran()" title="Tutup">✕</button>' +
        '</div>' +
        '<div class="lms-tab-bar">' +
          '<button type="button" id="lmsTabBtn_materi" class="lms-tab-btn active" onclick="setSiswaLmsTab(\'materi\')">📖 Materi & Hari Ini</button>' +
          '<button type="button" id="lmsTabBtn_tugas" class="lms-tab-btn" onclick="setSiswaLmsTab(\'tugas\')">📝 Tugas</button>' +
          '<button type="button" id="lmsTabBtn_ulangan" class="lms-tab-btn" onclick="setSiswaLmsTab(\'ulangan\')">🎯 Ulangan Harian</button>' +
        '</div>' +
        '<div id="lmsSiswaBody" class="lms-body">' +
          '<div style="text-align:center;padding:40px 20px;color:#64748b;">⏳ Memuat data pembelajaran...</div>' +
        '</div>' +
      '</div>';
    document.body.appendChild(m);

    // Sub-modal umum (Preview Materi / Form Kumpul Tugas / Ulangan / Cetak RPP)
    if (!document.getElementById('modalLmsSub')) {
      var sm = document.createElement('div');
      sm.id = 'modalLmsSub';
      sm.className = 'lms-submodal hidden';
      sm.innerHTML =
        '<div class="lms-submodal-card" id="modalLmsSubCard">' +
          '<div class="lms-submodal-head">' +
            '<h3 id="modalLmsSubTitle">Detail</h3>' +
            '<button type="button" class="lms-close-btn" onclick="tutupLmsSubModal()">✕</button>' +
          '</div>' +
          '<div class="lms-submodal-body" id="modalLmsSubBody"></div>' +
          '<div class="lms-submodal-foot" id="modalLmsSubFoot"></div>' +
        '</div>';
      document.body.appendChild(sm);
    }
  }

  async function bukaModalPembelajaran(defaultTab) {
    buatElemenModalPembelajaranSiswa();
    var m = document.getElementById('modalPembelajaranSiswa');
    m.classList.remove('hidden');
    document.body.style.overflow = 'hidden';

    if (defaultTab) SISWA_LMS_TAB = defaultTab;

    var sk = (typeof window.SISWA !== 'undefined' && window.SISWA && window.SISWA.kelas) ? window.SISWA.kelas : '';
    var nis = (typeof window.SISWA !== 'undefined' && window.SISWA && window.SISWA.nis) ? window.SISWA.nis : '';
    var nama = (typeof window.SISWA !== 'undefined' && window.SISWA && window.SISWA.nama) ? window.SISWA.nama : '';
    var subHdr = document.getElementById('lmsSiswaSubHeader');
    if (subHdr) subHdr.textContent = nama ? (nama + ' • Kelas ' + (sk || '-')) : 'Materi, Pengumpulan Tugas & Ulangan Harian';

    var body = document.getElementById('lmsSiswaBody');
    if (body) body.innerHTML = '<div style="text-align:center;padding:40px 20px;color:#64748b;">⏳ Menyinkronkan data pembelajaran...</div>';

    await lmsLoadAllMasterData(true);
    if (nis) await lmsLoadStudentSub(nis, nama, sk);

    setSiswaLmsTab(SISWA_LMS_TAB);
  }

  function tutupModalPembelajaran() {
    if (ACTIVE_EXAM.timerId) {
      if (!confirm('Ulangan harian sedang berlangsung! Keluar sekarang akan menghentikan timer Anda. Lanjutkan keluar?')) return;
      clearInterval(ACTIVE_EXAM.timerId);
      ACTIVE_EXAM.timerId = null;
    }
    var m = document.getElementById('modalPembelajaranSiswa');
    if (m) m.classList.add('hidden');
    document.body.style.overflow = '';
    updateBannerPembelajaranSiswa();
  }

  function tutupLmsSubModal() {
    if (ACTIVE_EXAM.timerId) {
      if (!confirm('Ulangan harian sedang berlangsung! Yakin ingin menutup jendela ujian?')) return;
      clearInterval(ACTIVE_EXAM.timerId);
      ACTIVE_EXAM.timerId = null;
    }
    var sm = document.getElementById('modalLmsSub');
    if (sm) sm.classList.add('hidden');
  }

  function setSiswaLmsTab(tab) {
    SISWA_LMS_TAB = tab || 'materi';
    ['materi', 'tugas', 'ulangan'].forEach(function (t) {
      var btn = document.getElementById('lmsTabBtn_' + t);
      if (btn) btn.classList.toggle('active', t === SISWA_LMS_TAB);
    });
    renderSiswaLmsContent();
  }

  function renderSiswaLmsContent() {
    var body = document.getElementById('lmsSiswaBody');
    if (!body) return;
    var sk = (typeof window.SISWA !== 'undefined' && window.SISWA && window.SISWA.kelas) ? window.SISWA.kelas : '';
    var sub = LMS_STATE.studentSub || createEmptyStudentSub('', '', sk);

    if (SISWA_LMS_TAB === 'materi') {
      var today = lmsTodayStr();
      var utamaToday = LMS_STATE.utama.filter(function (u) {
        return u.status !== 'Draft' && u.tanggal === today && kelasMatches(u.kelas, sk);
      });

      var h = '';
      // HERO: MATERI UTAMA HARI INI
      h += '<div class="lms-utama-hero">' +
        '<div class="lms-utama-pill">🌟 Yang Dipelajari Hari Ini (' + today + ')</div>';
      if (utamaToday.length === 0) {
        h += '<div style="font-size:13px;color:#cbd5e1;margin-top:4px;">Belum ada target pembelajaran khusus yang dijadwalkan untuk hari ini. Silakan pelajari daftar materi di bawah.</div>';
      } else {
        utamaToday.forEach(function (u) {
          h += '<div class="lms-utama-item">' +
            '<div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:4px;">' +
              '<span class="lms-tag lms-tag-blue">' + lmsEsc(u.mapel || 'Pembelajaran') + '</span>' +
              '<span style="font-size:11px;color:#93c5fd;">' + lmsEsc(u.kelas || 'Semua Kelas') + '</span>' +
            '</div>' +
            '<h4>' + lmsEsc(u.judul) + '</h4>' +
            (u.tujuan ? '<p>' + lmsEsc(u.tujuan) + '</p>' : '') +
            (u.catatan ? '<p style="margin-top:4px;color:#fbbf24;font-size:11.5px;">💡 ' + lmsEsc(u.catatan) + '</p>' : '') +
          '</div>';
        });
      }
      h += '</div>';

      // FILTER & DAFTAR MATERI
      var materiList = LMS_STATE.materi.filter(function (m) {
        return kelasMatches(m.kelas, sk);
      }).sort(function (a, b) {
        return String(b.tanggal || '').localeCompare(String(a.tanggal || ''));
      });

      var qMat = (document.getElementById('cariMateriSiswa') ? document.getElementById('cariMateriSiswa').value : '').toLowerCase().trim();
      if (qMat) {
        materiList = materiList.filter(function (m) {
          return (m.judul || '').toLowerCase().indexOf(qMat) !== -1 || (m.mapel || '').toLowerCase().indexOf(qMat) !== -1;
        });
      }

      h += '<div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:10px;flex-wrap:wrap;">' +
        '<h4 style="margin:0;font-size:14.5px;font-weight:800;color:#0f172a;">📖 Daftar Materi Pelajaran (' + materiList.length + ')</h4>' +
        '<input type="search" id="cariMateriSiswa" placeholder="🔍 Cari materi / mapel..." value="' + lmsEsc(qMat) + '" oninput="renderSiswaLmsContent()" style="padding:7px 12px;border:1.5px solid #cbd5e1;border-radius:9px;font-size:12.5px;max-width:210px;width:100%;" />' +
      '</div>';

      if (materiList.length === 0) {
        h += '<div class="lms-empty">Belum ada materi pembelajaran untuk kelas Anda.</div>';
      } else {
        h += '<div class="lms-card-list">';
        materiList.forEach(function (m) {
          var isRead = sub.readMateriIds.indexOf(m.id) !== -1;
          h += '<div class="lms-card">' +
            '<div class="lms-card-top">' +
              '<h5 class="lms-card-title">' + lmsEsc(m.judul) + '</h5>' +
              (isRead ? '<span class="lms-tag lms-tag-green">✅ Selesai</span>' : '<span class="lms-tag lms-tag-slate">Belum Dibaca</span>') +
            '</div>' +
            '<div class="lms-card-meta">' +
              '<span class="lms-tag lms-tag-blue">' + lmsEsc(m.mapel || 'Umum') + '</span>' +
              '<span class="lms-tag lms-tag-purple">' + lmsEsc(m.tipe || 'Teks') + '</span>' +
              (m.tanggal ? '<span class="lms-tag lms-tag-slate">📅 ' + lmsEsc(m.tanggal) + '</span>' : '') +
            '</div>' +
            (m.isi ? '<p class="lms-card-desc">' + lmsEsc(m.isi.slice(0, 140)) + (m.isi.length > 140 ? '...' : '') + '</p>' : '') +
            '<div class="lms-card-actions">' +
              '<button type="button" class="lms-btn lms-btn-primary lms-btn-sm" onclick="bukaDetailMateriSiswa(\'' + lmsEsc(m.id) + '\')">📖 Buka Materi</button>' +
              '<button type="button" class="lms-btn ' + (isRead ? 'lms-btn-outline' : 'lms-btn-success') + ' lms-btn-sm" onclick="toggleSiswaBacaMateri(\'' + lmsEsc(m.id) + '\')">' +
                (isRead ? '↩️ Batal Selesai' : '✅ Tandai Dipelajari') +
              '</button>' +
            '</div>' +
          '</div>';
        });
        h += '</div>';
      }
      body.innerHTML = h;
      return;
    }

    if (SISWA_LMS_TAB === 'tugas') {
      var tugasList = LMS_STATE.tugas.filter(function (t) {
        return kelasMatches(t.kelas, sk);
      }).sort(function (a, b) {
        return String(b.tanggal || '').localeCompare(String(a.tanggal || ''));
      });

      var hT = '<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px;">' +
        '<h4 style="margin:0;font-size:14.5px;font-weight:800;color:#0f172a;">📝 Daftar & Pengumpulan Tugas (' + tugasList.length + ')</h4>' +
      '</div>';

      if (tugasList.length === 0) {
        hT += '<div class="lms-empty">Belum ada tugas yang diberikan untuk kelas Anda.</div>';
      } else {
        hT += '<div class="lms-card-list">';
        tugasList.forEach(function (t) {
          var mySub = sub.tugasSub[t.id];
          var stBadge = '<span class="lms-tag lms-tag-amber">⏳ Belum Dikumpulkan</span>';
          if (mySub) {
            if (mySub.status === 'Dinilai' && mySub.nilai !== undefined && mySub.nilai !== null && mySub.nilai !== '') {
              stBadge = '<span class="lms-tag lms-tag-green">🏆 Dinilai: ' + lmsEsc(mySub.nilai) + '/' + (t.maxSkor || 100) + '</span>';
            } else if (mySub.status === 'Revisi') {
              stBadge = '<span class="lms-tag lms-tag-red">⚠️ Perlu Revisi</span>';
            } else {
              stBadge = '<span class="lms-tag lms-tag-blue">✅ Sudah Dikumpulkan</span>';
            }
          }
          var isClosed = t.status === 'Ditutup';

          hT += '<div class="lms-card">' +
            '<div class="lms-card-top">' +
              '<h5 class="lms-card-title">' + lmsEsc(t.judul) + '</h5>' +
              stBadge +
            '</div>' +
            '<div class="lms-card-meta">' +
              '<span class="lms-tag lms-tag-blue">' + lmsEsc(t.mapel || 'Umum') + '</span>' +
              (t.deadline ? '<span class="lms-tag lms-tag-red">⏰ Batas: ' + lmsEsc(t.deadline) + '</span>' : '') +
              (isClosed ? '<span class="lms-tag lms-tag-slate">🔒 Ditutup</span>' : '') +
            '</div>' +
            '<p class="lms-card-desc">' + lmsEsc(t.instruksi || '-') + '</p>' +
            (t.fileUrl ? '<div style="margin-bottom:8px;"><a href="' + lmsEsc(t.fileUrl) + '" target="_blank" class="lms-btn lms-btn-outline lms-btn-sm">📎 Lihat Lampiran Soal (' + lmsEsc(t.fileName || 'File') + ')</a></div>' : '') +
            (mySub && mySub.feedback ? '<div style="background:#f0fdf4;border:1px solid #bbf7d0;padding:8px 10px;border-radius:9px;margin-bottom:8px;font-size:12px;color:#065f46;"><b>💬 Catatan Guru:</b> ' + lmsEsc(mySub.feedback) + '</div>' : '') +
            '<div class="lms-card-actions">' +
              (!isClosed ? '<button type="button" class="lms-btn lms-btn-primary lms-btn-sm" onclick="bukaFormKumpulTugasSiswa(\'' + lmsEsc(t.id) + '\')">' + (mySub ? '✏️ Lihat / Edit Jawaban' : '📤 Kumpulkan Tugas') + '</button>' : '<span style="font-size:11.5px;color:#64748b;">Pengumpulan tugas sudah ditutup oleh guru.</span>') +
            '</div>' +
          '</div>';
        });
        hT += '</div>';
      }
      body.innerHTML = hT;
      return;
    }

    if (SISWA_LMS_TAB === 'ulangan') {
      var tesList = LMS_STATE.tes.filter(function (t) {
        return t.status !== 'Draft' && kelasMatches(t.kelas, sk);
      }).sort(function (a, b) {
        return String(b.tanggal || '').localeCompare(String(a.tanggal || ''));
      });

      var hU = '<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px;">' +
        '<h4 style="margin:0;font-size:14.5px;font-weight:800;color:#0f172a;">🎯 Ulangan Harian & Tes Online (' + tesList.length + ')</h4>' +
      '</div>';

      if (tesList.length === 0) {
        hU += '<div class="lms-empty">Belum ada ulangan harian yang aktif untuk kelas Anda.</div>';
      } else {
        hU += '<div class="lms-card-list">';
        tesList.forEach(function (t) {
          var myRes = sub.tesSub[t.id];
          var soalCount = Array.isArray(t.soal) ? t.soal.length : 0;
          var hasEsai = Array.isArray(t.soal) && t.soal.some(function (q) { return q.tipe === 'esai'; });

          var stBadge = '<span class="lms-tag lms-tag-blue">✨ Siap Dikerjakan</span>';
          if (myRes) {
            if (myRes.status === 'Dinilai' || !hasEsai) {
              var passed = (myRes.finalNilai >= (parseFloat(t.kkm) || 75));
              stBadge = '<span class="lms-tag ' + (passed ? 'lms-tag-green' : 'lms-tag-amber') + '">🏆 Nilai: ' + myRes.finalNilai + ' (' + (passed ? 'Tuntas' : 'Perlu Bimbingan') + ')</span>';
            } else {
              stBadge = '<span class="lms-tag lms-tag-purple">⏳ Selesai (PG: ' + myRes.pgScore + ', Menunggu Koreksi Esai)</span>';
            }
          } else if (t.status === 'Ditutup') {
            stBadge = '<span class="lms-tag lms-tag-slate">🔒 Ditutup</span>';
          }

          hU += '<div class="lms-card">' +
            '<div class="lms-card-top">' +
              '<h5 class="lms-card-title">' + lmsEsc(t.judul) + '</h5>' +
              stBadge +
            '</div>' +
            '<div class="lms-card-meta">' +
              '<span class="lms-tag lms-tag-blue">' + lmsEsc(t.mapel || 'Umum') + '</span>' +
              '<span class="lms-tag lms-tag-purple">❓ ' + soalCount + ' Soal</span>' +
              '<span class="lms-tag lms-tag-amber">⏱️ ' + (t.durasi || 30) + ' Menit</span>' +
              '<span class="lms-tag lms-tag-slate">KKM: ' + (t.kkm || 75) + '</span>' +
            '</div>' +
            (myRes && myRes.feedback ? '<div style="background:#f0fdf4;border:1px solid #bbf7d0;padding:8px 10px;border-radius:9px;margin-bottom:8px;font-size:12px;color:#065f46;"><b>💬 Catatan Guru:</b> ' + lmsEsc(myRes.feedback) + '</div>' : '') +
            '<div class="lms-card-actions">';

          if (!myRes && t.status === 'Aktif' && soalCount > 0) {
            hU += '<button type="button" class="lms-btn lms-btn-primary lms-btn-sm" onclick="mulaiUlanganSiswa(\'' + lmsEsc(t.id) + '\')">▶️ Mulai Kerjakan Ulangan</button>';
          } else if (myRes) {
            hU += '<button type="button" class="lms-btn lms-btn-outline lms-btn-sm" onclick="lihatHasilUlanganSiswa(\'' + lmsEsc(t.id) + '\')">📊 Lihat Detail Hasil</button>';
          } else if (soalCount === 0) {
            hU += '<span style="font-size:11.5px;color:#64748b;">Soal ulangan sedang disiapkan guru.</span>';
          }
          hU += '</div></div>';
        });
        hU += '</div>';
      }
      body.innerHTML = hU;
    }
  }

  function convertYouTubeEmbed(url) {
    if (!url) return '';
    var m = url.match(/(?:youtube\.com\/watch\?v=|youtu\.be\/|youtube\.com\/embed\/)([a-zA-Z0-9_-]{6,})/);
    if (m && m[1]) {
      return 'https://www.youtube.com/embed/' + m[1];
    }
    return '';
  }

  function bukaDetailMateriSiswa(materiId) {
    var m = LMS_STATE.materi.filter(function (x) { return x.id === materiId; })[0];
    if (!m) return;

    var sm = document.getElementById('modalLmsSub');
    document.getElementById('modalLmsSubTitle').textContent = '📖 ' + m.judul;

    var sub = LMS_STATE.studentSub || createEmptyStudentSub('', '', '');
    var isRead = sub.readMateriIds.indexOf(m.id) !== -1;

    var mediaHtml = '';
    if (m.fileUrl) {
      var ytEmbed = convertYouTubeEmbed(m.fileUrl);
      if (ytEmbed) {
        mediaHtml = '<div style="margin-bottom:14px;border-radius:12px;overflow:hidden;background:#000;aspect-ratio:16/9;">' +
          '<iframe src="' + ytEmbed + '" style="width:100%;height:100%;border:none;" allowfullscreen></iframe></div>';
      } else if (m.tipe === 'Gambar' || /\.(jpg|jpeg|png|gif|webp)$/i.test(m.fileUrl) || m.fileUrl.indexOf('data:image/') === 0) {
        mediaHtml = '<div style="margin-bottom:14px;text-align:center;"><img src="' + lmsEsc(m.fileUrl) + '" style="max-width:100%;border-radius:12px;border:1px solid #cbd5e1;"></div>';
      } else {
        mediaHtml = '<div style="margin-bottom:14px;background:#eff6ff;border:1px solid #bfdbfe;padding:12px;border-radius:12px;display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap;">' +
          '<div><b style="color:#1e40af;font-size:13px;">📎 Lampiran Materi</b><div style="font-size:11.5px;color:#475569;">' + lmsEsc(m.fileName || m.fileUrl) + '</div></div>' +
          '<a href="' + lmsEsc(m.fileUrl) + '" target="_blank" download="' + lmsEsc(m.fileName || 'Materi') + '" class="lms-btn lms-btn-primary lms-btn-sm">⬇️ Buka / Unduh Materi</a>' +
        '</div>';
      }
    }

    document.getElementById('modalLmsSubBody').innerHTML =
      '<div class="lms-card-meta" style="margin-bottom:12px;">' +
        '<span class="lms-tag lms-tag-blue">' + lmsEsc(m.mapel || 'Umum') + '</span>' +
        '<span class="lms-tag lms-tag-purple">' + lmsEsc(m.kelas || 'Semua Kelas') + '</span>' +
        (m.tanggal ? '<span class="lms-tag lms-tag-slate">📅 ' + lmsEsc(m.tanggal) + '</span>' : '') +
      '</div>' +
      mediaHtml +
      '<div style="font-size:13.5px;line-height:1.7;color:#1e293b;white-space:pre-line;background:#f8fafc;padding:14px;border-radius:12px;border:1px solid #e2e8f0;">' +
        lmsEsc(m.isi || 'Tidak ada ringkasan teks tambahan.') +
      '</div>';

    document.getElementById('modalLmsSubFoot').innerHTML =
      '<button type="button" class="lms-btn lms-btn-outline" onclick="tutupLmsSubModal()">Tutup</button>' +
      '<button type="button" class="lms-btn ' + (isRead ? 'lms-btn-outline' : 'lms-btn-success') + '" onclick="toggleSiswaBacaMateri(\'' + lmsEsc(m.id) + '\', true)">' +
        (isRead ? '✅ Sudah Dipelajari' : '✅ Tandai Sudah Dipelajari') +
      '</button>';

    sm.classList.remove('hidden');
  }

  async function toggleSiswaBacaMateri(materiId, closeSub) {
    if (typeof window.SISWA === 'undefined' || !window.SISWA || !window.SISWA.nis) {
      lmsToast('Login sebagai siswa terlebih dahulu.', 'err');
      return;
    }
    var nis = window.SISWA.nis;
    await lmsSaveStudentSub(nis, function (sub) {
      var idx = sub.readMateriIds.indexOf(materiId);
      if (idx === -1) sub.readMateriIds.push(materiId);
      else if (!closeSub) sub.readMateriIds.splice(idx, 1);
      sub.nama = window.SISWA.nama;
      sub.kelas = window.SISWA.kelas;
      return sub;
    });
    if (closeSub) tutupLmsSubModal();
    renderSiswaLmsContent();
    lmsToast('Progres belajar diperbarui!', 'ok');
  }

  function bukaFormKumpulTugasSiswa(tugasId) {
    var t = LMS_STATE.tugas.filter(function (x) { return x.id === tugasId; })[0];
    if (!t) return;
    LMS_TEMP_FILE = null;
    var sub = LMS_STATE.studentSub || createEmptyStudentSub('', '', '');
    var mySub = sub.tugasSub[tugasId] || {};

    document.getElementById('modalLmsSubTitle').textContent = '📝 Kumpulkan Tugas';
    document.getElementById('modalLmsSubBody').innerHTML =
      '<div style="background:#eff6ff;border:1px solid #bfdbfe;padding:12px;border-radius:12px;margin-bottom:14px;">' +
        '<h4 style="margin:0 0 4px;font-size:14px;color:#1e3a8a;">' + lmsEsc(t.judul) + '</h4>' +
        '<p style="margin:0;font-size:12px;color:#334155;white-space:pre-line;">' + lmsEsc(t.instruksi || '') + '</p>' +
      '</div>' +
      '<div class="lms-field" style="margin-bottom:12px;">' +
        '<label>Jawaban / Ringkasan Tugas Anda *</label>' +
        '<textarea id="lmsTugasJawabText" rows="5" placeholder="Tulis jawaban tugas Anda di sini...">' + lmsEsc(mySub.jawabanText || '') + '</textarea>' +
      '</div>' +
      '<div class="lms-field">' +
        '<label>Unggah File Lampiran / Foto Tugas (Opsional, Gambar atau PDF)</label>' +
        '<input type="file" id="lmsTugasFileInput" accept="image/*,.pdf,.doc,.docx" onchange="prosesFileDipilihLms(this, \'lmsTugasFilePreview\')" />' +
        '<div id="lmsTugasFilePreview">' +
          (mySub.fileUrl ? '<div style="margin-top:6px;font-size:11.5px;color:#059669;">📎 File sebelumnya: <a href="' + lmsEsc(mySub.fileUrl) + '" target="_blank">' + lmsEsc(mySub.fileName || 'Lihat Lampiran') + '</a></div>' : '') +
        '</div>' +
      '</div>';

    document.getElementById('modalLmsSubFoot').innerHTML =
      '<button type="button" class="lms-btn lms-btn-outline" onclick="tutupLmsSubModal()">Batal</button>' +
      '<button type="button" id="btnKirimTugasSiswa" class="lms-btn lms-btn-success" onclick="simpanPengumpulanTugasSiswa(\'' + lmsEsc(t.id) + '\')">🚀 Kirim Jawaban Tugas</button>';

    document.getElementById('modalLmsSub').classList.remove('hidden');
  }

  async function simpanPengumpulanTugasSiswa(tugasId) {
    if (typeof window.SISWA === 'undefined' || !window.SISWA || !window.SISWA.nis) return;
    var jawab = (document.getElementById('lmsTugasJawabText').value || '').trim();
    var existing = (LMS_STATE.studentSub && LMS_STATE.studentSub.tugasSub && LMS_STATE.studentSub.tugasSub[tugasId]) || {};

    if (!jawab && !LMS_TEMP_FILE && !existing.fileUrl) {
      lmsToast('Mohon isi jawaban teks atau unggah file tugas.', 'err');
      return;
    }

    var btn = document.getElementById('btnKirimTugasSiswa');
    if (btn) { btn.disabled = true; btn.textContent = '⏳ Mengirim...'; }

    try {
      var fileUrl = existing.fileUrl || '';
      var fileName = existing.fileName || '';
      if (LMS_TEMP_FILE) {
        var uploaded = await uploadFileLmsKeCloud(LMS_TEMP_FILE, 'tugas_' + window.SISWA.nis);
        fileUrl = uploaded.url;
        fileName = uploaded.name;
      }

      await lmsSaveStudentSub(window.SISWA.nis, function (sub) {
        sub.nama = window.SISWA.nama;
        sub.kelas = window.SISWA.kelas;
        sub.tugasSub[tugasId] = Object.assign({}, sub.tugasSub[tugasId] || {}, {
          jawabanText: jawab,
          fileUrl: fileUrl,
          fileName: fileName,
          status: (existing.status === 'Dinilai') ? 'Dinilai' : 'Menunggu',
          submittedAt: new Date().toISOString()
        });
        return sub;
      });

      tutupLmsSubModal();
      renderSiswaLmsContent();
      lmsToast('✅ Tugas berhasil dikirim!', 'ok');
    } catch (err) {
      lmsToast('Gagal mengirim tugas: ' + err.message, 'err');
    } finally {
      if (btn) { btn.disabled = false; btn.textContent = '🚀 Kirim Jawaban Tugas'; }
    }
  }

  // --- ULANGAN HARIAN SISWA ---
  function mulaiUlanganSiswa(tesId) {
    var tes = LMS_STATE.tes.filter(function (x) { return x.id === tesId; })[0];
    if (!tes || !Array.isArray(tes.soal) || tes.soal.length === 0) return;

    var durasi = parseInt(tes.durasi, 10) || 30;
    if (!confirm('Anda akan memulai ulangan "' + tes.judul + '".\nJumlah Soal: ' + tes.soal.length + '\nDurasi Waktu: ' + durasi + ' menit.\n\nSiap mulai sekarang?')) {
      return;
    }

    var questions = tes.soal.slice();
    if (tes.acakSoal) {
      questions.sort(function () { return Math.random() - 0.5; });
    }

    ACTIVE_EXAM = {
      tes: tes,
      questions: questions,
      currentIndex: 0,
      answers: {},
      secondsLeft: durasi * 60,
      startedAt: new Date().toISOString(),
      timerId: null
    };

    document.getElementById('modalLmsSubTitle').textContent = '🎯 ' + tes.judul;
    renderExamStep();
    document.getElementById('modalLmsSub').classList.remove('hidden');

    ACTIVE_EXAM.timerId = setInterval(function () {
      ACTIVE_EXAM.secondsLeft--;
      var tEl = document.getElementById('lmsExamTimerText');
      if (tEl) tEl.textContent = formatExamSeconds(ACTIVE_EXAM.secondsLeft);
      if (ACTIVE_EXAM.secondsLeft <= 0) {
        clearInterval(ACTIVE_EXAM.timerId);
        ACTIVE_EXAM.timerId = null;
        lmsToast('⏰ Waktu habis! Jawaban otomatis dikumpulkan.', 'warn');
        submitUlanganSiswa(true);
      }
    }, 1000);
  }

  function formatExamSeconds(sec) {
    if (sec < 0) sec = 0;
    var m = Math.floor(sec / 60);
    var s = sec % 60;
    return ('0' + m).slice(-2) + ':' + ('0' + s).slice(-2);
  }

  function renderExamStep() {
    var qList = ACTIVE_EXAM.questions;
    var idx = ACTIVE_EXAM.currentIndex;
    var q = qList[idx];
    if (!q) return;

    var navHtml = '<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px;">' +
      '<span style="font-size:12.5px;font-weight:800;color:#1e3a8a;">Soal ' + (idx + 1) + ' dari ' + qList.length + '</span>' +
      '<span class="lms-exam-timer">⏱️ <span id="lmsExamTimerText">' + formatExamSeconds(ACTIVE_EXAM.secondsLeft) + '</span></span>' +
    '</div>' +
    '<div class="lms-exam-nav-grid">';
    qList.forEach(function (item, i) {
      var answered = ACTIVE_EXAM.answers[item.id] !== undefined && String(ACTIVE_EXAM.answers[item.id]).trim() !== '';
      navHtml += '<button type="button" class="lms-exam-num ' + (i === idx ? 'current' : (answered ? 'answered' : '')) + '" onclick="pindahSoalUjian(' + i + ')">' + (i + 1) + '</button>';
    });
    navHtml += '</div>';

    var qHtml = '<div style="background:#f8fafc;border:1.5px solid #cbd5e1;border-radius:14px;padding:14px;margin-bottom:12px;">' +
      '<div style="margin-bottom:8px;"><span class="lms-tag lms-tag-purple">' + (q.tipe === 'esai' ? '📝 Esai / Uraian' : '🔘 Pilihan Ganda') + ' (' + (q.poin || 10) + ' Poin)</span></div>' +
      '<div style="font-size:14px;font-weight:700;color:#0f172a;line-height:1.55;white-space:pre-line;">' + lmsEsc(q.pertanyaan) + '</div>' +
    '</div>';

    var curAns = ACTIVE_EXAM.answers[q.id] || '';
    if (q.tipe === 'esai') {
      qHtml += '<div class="lms-field"><label>Jawaban Uraian Anda:</label>' +
        '<textarea id="lmsExamEsaiInput" rows="5" placeholder="Ketik jawaban esai dengan lengkap..." oninput="simpanJawabanSoalAktif(this.value)">' + lmsEsc(curAns) + '</textarea></div>';
    } else {
      ['A', 'B', 'C', 'D', 'E'].forEach(function (opt) {
        var optText = q['opsi' + opt];
        if (!optText) return;
        var isSel = curAns === opt;
        qHtml += '<div class="lms-option-card ' + (isSel ? 'selected' : '') + '" onclick="pilihOpsiUjian(\'' + opt + '\')">' +
          '<b style="width:24px;height:24px;border-radius:50%;background:' + (isSel ? '#2563eb' : '#e2e8f0') + ';color:' + (isSel ? '#fff' : '#334155') + ';display:flex;align-items:center;justify-content:center;font-size:12px;flex-shrink:0;">' + opt + '</b>' +
          '<div style="font-size:13.5px;color:#0f172a;line-height:1.45;">' + lmsEsc(optText) + '</div>' +
        '</div>';
      });
    }

    document.getElementById('modalLmsSubBody').innerHTML = navHtml + qHtml;

    var footHtml = '';
    if (idx > 0) {
      footHtml += '<button type="button" class="lms-btn lms-btn-outline" onclick="pindahSoalUjian(' + (idx - 1) + ')">⬅️ Sebelumnya</button>';
    }
    if (idx < qList.length - 1) {
      footHtml += '<button type="button" class="lms-btn lms-btn-primary" onclick="pindahSoalUjian(' + (idx + 1) + ')">Selanjutnya ➡️</button>';
    } else {
      footHtml += '<button type="button" class="lms-btn lms-btn-success" onclick="submitUlanganSiswa(false)">🏁 Selesai & Kumpulkan</button>';
    }
    document.getElementById('modalLmsSubFoot').innerHTML = footHtml;
  }

  function pindahSoalUjian(i) {
    ACTIVE_EXAM.currentIndex = i;
    renderExamStep();
  }

  function pilihOpsiUjian(opt) {
    var q = ACTIVE_EXAM.questions[ACTIVE_EXAM.currentIndex];
    if (!q) return;
    ACTIVE_EXAM.answers[q.id] = opt;
    renderExamStep();
  }

  function simpanJawabanSoalAktif(val) {
    var q = ACTIVE_EXAM.questions[ACTIVE_EXAM.currentIndex];
    if (!q) return;
    ACTIVE_EXAM.answers[q.id] = val;
  }

  async function submitUlanganSiswa(autoSubmit) {
    var tes = ACTIVE_EXAM.tes;
    if (!tes) return;
    if (!autoSubmit) {
      var unanswered = ACTIVE_EXAM.questions.filter(function (q) {
        return ACTIVE_EXAM.answers[q.id] === undefined || String(ACTIVE_EXAM.answers[q.id]).trim() === '';
      }).length;
      var warn = unanswered > 0 ? ('Masih ada ' + unanswered + ' soal yang belum dijawab.\n') : '';
      if (!confirm(warn + 'Yakin ingin mengumpulkan jawaban ulangan sekarang?')) return;
    }

    if (ACTIVE_EXAM.timerId) {
      clearInterval(ACTIVE_EXAM.timerId);
      ACTIVE_EXAM.timerId = null;
    }

    // Hitung skor Pilihan Ganda otomatis
    var pgScore = 0;
    var maxScore = 0;
    var hasEsai = false;
    var pgCorrectCount = 0;
    var pgTotalCount = 0;

    (tes.soal || []).forEach(function (q) {
      var poin = parseFloat(q.poin) || 10;
      maxScore += poin;
      if (q.tipe === 'esai') {
        hasEsai = true;
      } else {
        pgTotalCount++;
        if (ACTIVE_EXAM.answers[q.id] && String(ACTIVE_EXAM.answers[q.id]).toUpperCase() === String(q.kunci || '').toUpperCase()) {
          pgScore += poin;
          pgCorrectCount++;
        }
      }
    });

    var finalNilai = maxScore > 0 ? Math.round((pgScore / maxScore) * 100) : 0;
    var record = {
      answers: ACTIVE_EXAM.answers,
      pgScore: pgScore,
      pgCorrectCount: pgCorrectCount,
      pgTotalCount: pgTotalCount,
      esaiScores: {},
      esaiScore: 0,
      totalScore: pgScore,
      maxScore: maxScore,
      finalNilai: finalNilai,
      feedback: '',
      status: hasEsai ? 'Menunggu Koreksi Esai' : 'Dinilai',
      startedAt: ACTIVE_EXAM.startedAt,
      submittedAt: new Date().toISOString()
    };

    if (typeof window.SISWA !== 'undefined' && window.SISWA && window.SISWA.nis) {
      await lmsSaveStudentSub(window.SISWA.nis, function (sub) {
        sub.nama = window.SISWA.nama;
        sub.kelas = window.SISWA.kelas;
        sub.tesSub[tes.id] = record;
        return sub;
      });
    }

    ACTIVE_EXAM.tes = null;
    document.getElementById('modalLmsSub').classList.add('hidden');
    renderSiswaLmsContent();
    lihatHasilUlanganSiswa(tes.id);
    lmsToast('✅ Ulangan harian berhasil dikumpulkan!', 'ok');
  }

  function lihatHasilUlanganSiswa(tesId) {
    var tes = LMS_STATE.tes.filter(function (x) { return x.id === tesId; })[0];
    var sub = LMS_STATE.studentSub || createEmptyStudentSub('', '', '');
    var myRes = sub.tesSub[tesId];
    if (!tes || !myRes) return;

    var kkm = parseFloat(tes.kkm) || 75;
    var passed = myRes.finalNilai >= kkm;

    var h = '<div style="text-align:center;padding:14px;background:' + (passed ? '#ecfdf5' : '#fffbeb') + ';border:1.5px solid ' + (passed ? '#86efac' : '#fde68a') + ';border-radius:14px;margin-bottom:14px;">' +
      '<div style="font-size:12px;font-weight:700;color:#475569;">NILAI ULANGAN HARIAN</div>' +
      '<div style="font-size:38px;font-weight:900;color:' + (passed ? '#047857' : '#b45309') + ';margin:4px 0;">' + myRes.finalNilai + '</div>' +
      '<div style="font-size:12.5px;font-weight:700;">' + lmsEsc(myRes.status) + ' • KKM ' + kkm + ' (' + (passed ? '🎉 Tuntas' : '📚 Perlu Bimbingan') + ')</div>' +
      '<div style="font-size:11.5px;color:#64748b;margin-top:4px;">PG Benar: ' + (myRes.pgCorrectCount || 0) + '/' + (myRes.pgTotalCount || 0) + ' • Total Poin: ' + myRes.totalScore + '/' + myRes.maxScore + '</div>' +
    '</div>';

    if (tes.tampilNilai !== false) {
      h += '<h5 style="margin:0 0 8px;font-size:13px;font-weight:800;">Ringkasan Jawaban Anda:</h5>';
      (tes.soal || []).forEach(function (q, i) {
        var ans = myRes.answers ? myRes.answers[q.id] : '-';
        var isPg = q.tipe !== 'esai';
        var isRight = isPg && ans && String(ans).toUpperCase() === String(q.kunci || '').toUpperCase();
        h += '<div style="border:1px solid #e2e8f0;border-radius:10px;padding:10px;margin-bottom:8px;font-size:12.5px;">' +
          '<b>' + (i + 1) + '. ' + lmsEsc(q.pertanyaan) + '</b><br>' +
          '<span style="color:#475569;">Jawaban Anda: <b>' + lmsEsc(ans || '(Kosong)') + '</b></span> ' +
          (isPg ? (isRight ? '<span class="lms-tag lms-tag-green">✓ Benar</span>' : '<span class="lms-tag lms-tag-red">✕ Kunci: ' + lmsEsc(q.kunci) + '</span>') : '<span class="lms-tag lms-tag-purple">Poin Esai: ' + ((myRes.esaiScores && myRes.esaiScores[q.id]) || 0) + '/' + (q.poin || 10) + '</span>') +
        '</div>';
      });
    } else {
      h += '<div class="lms-empty">Detail kunci & pembahasan disembunyikan oleh guru.</div>';
    }

    document.getElementById('modalLmsSubTitle').textContent = '📊 Hasil: ' + tes.judul;
    document.getElementById('modalLmsSubBody').innerHTML = h;
    document.getElementById('modalLmsSubFoot').innerHTML = '<button type="button" class="lms-btn lms-btn-primary" onclick="tutupLmsSubModal()">Tutup</button>';
    document.getElementById('modalLmsSub').classList.remove('hidden');
  }

  // ============================================================================
  // 6. PANEL ADMIN PEMBELAJARAN (UTAMA HARI INI, RPP, MATERI, TUGAS, TES)
  // ============================================================================
  async function renderAdminPembelajaran(forceReload) {
    var c = document.getElementById('pembelajaranAdminContainer');
    if (!c) return;

    if (!LMS_STATE.loaded || LMS_STATE.activePrefix !== getLmsPrefix() || forceReload) {
      c.innerHTML = '<div style="text-align:center;padding:40px;color:var(--muted);">⏳ Memuat modul pembelajaran & data nilai siswa...</div>';
      await lmsLoadAllMasterData(true);
      await lmsLoadAllStudentSubsForAdmin();
    }

    var today = lmsTodayStr();
    var countUtamaToday = LMS_STATE.utama.filter(function (u) { return u.tanggal === today; }).length;

    // Hitung tugas perlu dinilai
    var countTugasPerluNilai = 0;
    var countTesPerluNilai = 0;
    Object.keys(LMS_STATE.allStudentSubs).forEach(function (nis) {
      var st = LMS_STATE.allStudentSubs[nis];
      if (st.tugasSub) {
        Object.keys(st.tugasSub).forEach(function (tid) {
          if (st.tugasSub[tid] && st.tugasSub[tid].status !== 'Dinilai') countTugasPerluNilai++;
        });
      }
      if (st.tesSub) {
        Object.keys(st.tesSub).forEach(function (tid) {
          if (st.tesSub[tid] && st.tesSub[tid].status === 'Menunggu Koreksi Esai') countTesPerluNilai++;
        });
      }
    });

    var h = '<div class="lms-admin-wrap">' +
      '<div class="lms-admin-kpi-grid">' +
        '<div class="lms-kpi-box">' +
          '<div class="lms-kpi-ic" style="background:#eff6ff;color:#1d4ed8;">🌟</div>' +
          '<div><div class="lms-kpi-val">' + countUtamaToday + ' <span style="font-size:12px;font-weight:600;color:var(--muted);">/ ' + LMS_STATE.utama.length + '</span></div><div class="lms-kpi-lbl">Utama Hari Ini</div></div>' +
        '</div>' +
        '<div class="lms-kpi-box">' +
          '<div class="lms-kpi-ic" style="background:#ecfdf5;color:#059669;">📑</div>' +
          '<div><div class="lms-kpi-val">' + LMS_STATE.rpp.length + '</div><div class="lms-kpi-lbl">RPP / Modul Ajar</div></div>' +
        '</div>' +
        '<div class="lms-kpi-box">' +
          '<div class="lms-kpi-ic" style="background:#f5f3ff;color:#7c3aed;">📖</div>' +
          '<div><div class="lms-kpi-val">' + LMS_STATE.materi.length + '</div><div class="lms-kpi-lbl">Materi Belajar</div></div>' +
        '</div>' +
        '<div class="lms-kpi-box">' +
          '<div class="lms-kpi-ic" style="background:#fffbeb;color:#d97706;">📝</div>' +
          '<div><div class="lms-kpi-val">' + LMS_STATE.tugas.length + ' <span style="font-size:11px;color:#d97706;">(' + countTugasPerluNilai + ' baru)</span></div><div class="lms-kpi-lbl">Tugas & Penilaian</div></div>' +
        '</div>' +
        '<div class="lms-kpi-box">' +
          '<div class="lms-kpi-ic" style="background:#fef2f2;color:#dc2626;">🎯</div>' +
          '<div><div class="lms-kpi-val">' + LMS_STATE.tes.length + ' <span style="font-size:11px;color:#dc2626;">(' + countTesPerluNilai + ' esai)</span></div><div class="lms-kpi-lbl">Tes / Ulangan Harian</div></div>' +
        '</div>' +
      '</div>' +

      '<div class="lms-admin-subtabs">' +
        '<button type="button" class="lms-admin-subtab ' + (ADMIN_LMS_TAB === 'utama' ? 'active' : '') + '" onclick="setAdminLmsTab(\'utama\')">🌟 Utama Hari Ini</button>' +
        '<button type="button" class="lms-admin-subtab ' + (ADMIN_LMS_TAB === 'rpp' ? 'active' : '') + '" onclick="setAdminLmsTab(\'rpp\')">📑 RPP / Modul Ajar</button>' +
        '<button type="button" class="lms-admin-subtab ' + (ADMIN_LMS_TAB === 'materi' ? 'active' : '') + '" onclick="setAdminLmsTab(\'materi\')">📖 Materi</button>' +
        '<button type="button" class="lms-admin-subtab ' + (ADMIN_LMS_TAB === 'tugas' ? 'active' : '') + '" onclick="setAdminLmsTab(\'tugas\')">📝 Tugas & Penilaian</button>' +
        '<button type="button" class="lms-admin-subtab ' + (ADMIN_LMS_TAB === 'tes' ? 'active' : '') + '" onclick="setAdminLmsTab(\'tes\')">🎯 Tes / Ulangan & Penilaian</button>' +
      '</div>' +

      '<div class="lms-admin-panel">';

    if (ADMIN_LMS_TAB === 'utama') h += renderAdminLmsUtama();
    else if (ADMIN_LMS_TAB === 'rpp') h += renderAdminLmsRpp();
    else if (ADMIN_LMS_TAB === 'materi') h += renderAdminLmsMateri();
    else if (ADMIN_LMS_TAB === 'tugas') h += renderAdminLmsTugas();
    else if (ADMIN_LMS_TAB === 'tes') h += renderAdminLmsTes();

    h += '</div></div>';
    c.innerHTML = h;
  }

  function setAdminLmsTab(tab) {
    ADMIN_LMS_TAB = tab || 'utama';
    ADMIN_TUGAS_VIEW = 'list';
    ADMIN_TES_VIEW = 'list';
    renderAdminPembelajaran(false);
  }

  function setAdminTugasView(v) {
    ADMIN_TUGAS_VIEW = v || 'list';
    renderAdminPembelajaran(false);
  }

  function setAdminTesView(v) {
    ADMIN_TES_VIEW = v || 'list';
    renderAdminPembelajaran(false);
  }

  // --- SUB-TAB 1: UTAMA HARI INI ---
  function renderAdminLmsUtama() {
    var filterTgl = (document.getElementById('lmsFilterUtamaTgl') ? document.getElementById('lmsFilterUtamaTgl').value : '') || '';
    var list = LMS_STATE.utama.filter(function (u) {
      if (filterTgl && u.tanggal !== filterTgl) return false;
      return true;
    }).sort(function (a, b) {
      return String(b.tanggal || '').localeCompare(String(a.tanggal || ''));
    });

    var h = '<div class="lms-admin-toolbar">' +
      '<div>' +
        '<h4 style="margin:0;font-size:15px;font-weight:800;">🌟 Target & Materi Utama yang Dipelajari Hari Itu</h4>' +
        '<div style="font-size:12px;color:var(--muted);">Otomatis tampil sebagai sorotan utama di menu Pembelajaran & Beranda Siswa.</div>' +
      '</div>' +
      '<div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;">' +
        '<input type="date" id="lmsFilterUtamaTgl" value="' + lmsEsc(filterTgl) + '" onchange="renderAdminPembelajaran(false)" style="padding:6px 10px;border:1px solid var(--border);border-radius:8px;font-size:12px;" />' +
        (filterTgl ? '<button type="button" class="lms-btn lms-btn-outline lms-btn-sm" onclick="document.getElementById(\'lmsFilterUtamaTgl\').value=\'\';renderAdminPembelajaran(false)">Semua Tgl</button>' : '') +
        (LMS_STATE.utama.length === 0 ? '<button type="button" class="lms-btn lms-btn-outline lms-btn-sm" onclick="muatContohDataPembelajaran()">✨ Muat Contoh Data</button>' : '') +
        '<button type="button" class="lms-btn lms-btn-primary lms-btn-sm" onclick="bukaFormLmsUtama()">➕ Tambah Agenda Utama</button>' +
      '</div>' +
    '</div>';

    if (list.length === 0) {
      h += '<div class="lms-empty">Belum ada agenda pembelajaran utama. Klik <b>"+ Tambah Agenda Utama"</b> untuk mengatur materi yang akan dipelajari hari ini.</div>';
    } else {
      h += '<div class="lms-table-wrap"><table class="lms-table">' +
        '<thead><tr><th>Tanggal</th><th>Kelas & Mapel</th><th>Topik Utama Hari Ini</th><th>Status</th><th>Aksi</th></tr></thead><tbody>';
      list.forEach(function (u) {
        var isToday = u.tanggal === lmsTodayStr();
        h += '<tr>' +
          '<td style="white-space:nowrap;"><b>' + lmsEsc(u.tanggal) + '</b>' + (isToday ? '<br><span class="lms-tag lms-tag-green">Hari Ini</span>' : '') + '</td>' +
          '<td><span class="lms-tag lms-tag-blue">' + lmsEsc(u.mapel || 'PAI') + '</span><br><span style="font-size:11.5px;color:var(--muted);">' + lmsEsc(u.kelas || 'Semua Kelas') + '</span></td>' +
          '<td><b>' + lmsEsc(u.judul) + '</b><div style="font-size:11.5px;color:var(--muted);margin-top:2px;">' + lmsEsc(u.tujuan || '') + '</div></td>' +
          '<td><span class="lms-tag ' + (u.status === 'Draft' ? 'lms-tag-slate' : 'lms-tag-green') + '">' + lmsEsc(u.status || 'Aktif') + '</span></td>' +
          '<td style="white-space:nowrap;">' +
            '<button type="button" class="lms-btn lms-btn-outline lms-btn-sm" onclick="bukaFormLmsUtama(\'' + lmsEsc(u.id) + '\')">✏️</button> ' +
            '<button type="button" class="lms-btn lms-btn-danger lms-btn-sm" onclick="hapusItemLms(\'utama\', \'' + lmsEsc(u.id) + '\')">🗑️</button>' +
          '</td>' +
        '</tr>';
      });
      h += '</tbody></table></div>';
    }
    return h;
  }

  function bukaFormLmsUtama(editId) {
    buatElemenModalPembelajaranSiswa();
    var u = editId ? (LMS_STATE.utama.filter(function (x) { return x.id === editId; })[0] || {}) : {};
    document.getElementById('modalLmsSubTitle').textContent = editId ? '✏️ Edit Pembelajaran Utama' : '🌟 Tambah Pembelajaran Utama Hari Ini';
    document.getElementById('modalLmsSubBody').innerHTML =
      '<div class="lms-form-grid">' +
        '<div class="lms-form-grid-2">' +
          '<div class="lms-field"><label>Tanggal Belajar *</label><input type="date" id="fUtamaTgl" value="' + lmsEsc(u.tanggal || lmsTodayStr()) + '"></div>' +
          '<div class="lms-field"><label>Target Kelas</label>' + buatSelectKelasHtml('fUtamaKelas', u.kelas || 'Semua Kelas', true) + '</div>' +
        '</div>' +
        '<div class="lms-form-grid-2">' +
          '<div class="lms-field"><label>Mata Pelajaran *</label><input type="text" id="fUtamaMapel" placeholder="Contoh: PAI & Budi Pekerti" value="' + lmsEsc(u.mapel || 'PAI & Budi Pekerti') + '"></div>' +
          '<div class="lms-field"><label>Status Tampil ke Siswa</label><select id="fUtamaStatus"><option value="Aktif"' + (u.status !== 'Draft' ? ' selected' : '') + '>Aktif (Tampilkan)</option><option value="Draft"' + (u.status === 'Draft' ? ' selected' : '') + '>Draft (Sembunyikan)</option></select></div>' +
        '</div>' +
        '<div class="lms-field"><label>Judul / Materi Utama yang Akan Dipelajari *</label><input type="text" id="fUtamaJudul" placeholder="Contoh: Tata Cara Sholat Berjamaah & Masbuq" value="' + lmsEsc(u.judul || '') + '"></div>' +
        '<div class="lms-field"><label>Tujuan & Fokus Pembelajaran Hari Ini</label><textarea id="fUtamaTujuan" rows="3" placeholder="Jelaskan poin penting yang harus dipahami siswa hari ini...">' + lmsEsc(u.tujuan || '') + '</textarea></div>' +
        '<div class="lms-field"><label>Catatan / Pesan Guru (Opsional)</label><input type="text" id="fUtamaCatatan" placeholder="Contoh: Jangan lupa kumpulkan tugas sebelum jam 15.00" value="' + lmsEsc(u.catatan || '') + '"></div>' +
      '</div>';

    document.getElementById('modalLmsSubFoot').innerHTML =
      '<button type="button" class="lms-btn lms-btn-outline" onclick="tutupLmsSubModal()">Batal</button>' +
      '<button type="button" class="lms-btn lms-btn-primary" onclick="simpanLmsUtama(\'' + lmsEsc(editId || '') + '\')">💾 Simpan Agenda</button>';
    document.getElementById('modalLmsSub').classList.remove('hidden');
  }

  async function simpanLmsUtama(editId) {
    var tgl = document.getElementById('fUtamaTgl').value || lmsTodayStr();
    var kelas = document.getElementById('fUtamaKelas').value || 'Semua Kelas';
    var mapel = document.getElementById('fUtamaMapel').value.trim() || 'PAI';
    var status = document.getElementById('fUtamaStatus').value || 'Aktif';
    var judul = document.getElementById('fUtamaJudul').value.trim();
    var tujuan = document.getElementById('fUtamaTujuan').value.trim();
    var catatan = document.getElementById('fUtamaCatatan').value.trim();

    if (!judul) { lmsToast('Judul materi utama wajib diisi.', 'err'); return; }

    var item = {
      id: editId || lmsUid('UTM'),
      tanggal: tgl, kelas: kelas, mapel: mapel, status: status,
      judul: judul, tujuan: tujuan, catatan: catatan,
      updatedAt: new Date().toISOString()
    };

    if (editId) {
      LMS_STATE.utama = LMS_STATE.utama.map(function (x) { return x.id === editId ? item : x; });
    } else {
      LMS_STATE.utama.unshift(item);
    }

    await lmsSaveKeyToCloud('utama', LMS_STATE.utama, 'Agenda Pembelajaran Utama');
    tutupLmsSubModal();
    renderAdminPembelajaran(false);
    lmsToast('✅ Agenda utama berhasil disimpan!', 'ok');
  }

  // --- SUB-TAB 2: RPP / MODUL AJAR ---
  function renderAdminLmsRpp() {
    var list = LMS_STATE.rpp.slice().sort(function (a, b) {
      return String(b.tanggal || '').localeCompare(String(a.tanggal || ''));
    });

    var h = '<div class="lms-admin-toolbar">' +
      '<div>' +
        '<h4 style="margin:0;font-size:15px;font-weight:800;">📑 RPP / Modul Ajar Guru</h4>' +
        '<div style="font-size:12px;color:var(--muted);">Kelola Rencana Pelaksanaan Pembelajaran lengkap beserta pratinjau cetak A4.</div>' +
      '</div>' +
      '<button type="button" class="lms-btn lms-btn-primary lms-btn-sm" onclick="bukaFormLmsRpp()">➕ Buat RPP Baru</button>' +
    '</div>';

    if (list.length === 0) {
      h += '<div class="lms-empty">Belum ada RPP / Modul Ajar. Klik <b>"+ Buat RPP Baru"</b> untuk menyusun RPP.</div>';
    } else {
      h += '<div class="lms-table-wrap"><table class="lms-table">' +
        '<thead><tr><th>Pertemuan / Tgl</th><th>Mapel & Kelas</th><th>Judul RPP & Tujuan</th><th>Aksi</th></tr></thead><tbody>';
      list.forEach(function (r) {
        h += '<tr>' +
          '<td style="white-space:nowrap;"><b>' + lmsEsc(r.tanggal || '-') + '</b><div style="font-size:11px;color:var(--muted);">Pert. ' + lmsEsc(r.pertemuan || '1') + ' • ' + lmsEsc(r.alokasi || '2 JP') + '</div></td>' +
          '<td><span class="lms-tag lms-tag-green">' + lmsEsc(r.mapel || 'PAI') + '</span><br><span style="font-size:11.5px;color:var(--muted);">' + lmsEsc(r.kelas || 'Semua Kelas') + '</span></td>' +
          '<td><b>' + lmsEsc(r.judul) + '</b><div style="font-size:11.5px;color:var(--muted);margin-top:2px;">' + lmsEsc((r.tujuan || '').slice(0, 100)) + '</div></td>' +
          '<td style="white-space:nowrap;">' +
            '<button type="button" class="lms-btn lms-btn-primary lms-btn-sm" onclick="previewCetakRpp(\'' + lmsEsc(r.id) + '\')">🖨️ Lihat/Cetak</button> ' +
            '<button type="button" class="lms-btn lms-btn-outline lms-btn-sm" onclick="bukaFormLmsRpp(\'' + lmsEsc(r.id) + '\')">✏️</button> ' +
            '<button type="button" class="lms-btn lms-btn-danger lms-btn-sm" onclick="hapusItemLms(\'rpp\', \'' + lmsEsc(r.id) + '\')">🗑️</button>' +
          '</td>' +
        '</tr>';
      });
      h += '</tbody></table></div>';
    }
    return h;
  }

  function bukaFormLmsRpp(editId) {
    buatElemenModalPembelajaranSiswa();
    LMS_TEMP_FILE = null;
    var r = editId ? (LMS_STATE.rpp.filter(function (x) { return x.id === editId; })[0] || {}) : {};
    document.getElementById('modalLmsSubTitle').textContent = editId ? '✏️ Edit RPP / Modul Ajar' : '📑 Buat RPP / Modul Ajar Baru';
    document.getElementById('modalLmsSubBody').innerHTML =
      '<div class="lms-form-grid">' +
        '<div class="lms-field"><label>Judul / Topik RPP *</label><input type="text" id="fRppJudul" placeholder="Contoh: Modul Ajar Fiqih Sholat Berjamaah" value="' + lmsEsc(r.judul || '') + '"></div>' +
        '<div class="lms-form-grid-2">' +
          '<div class="lms-field"><label>Mata Pelajaran</label><input type="text" id="fRppMapel" value="' + lmsEsc(r.mapel || 'PAI & Budi Pekerti') + '"></div>' +
          '<div class="lms-field"><label>Kelas / Tingkat</label>' + buatSelectKelasHtml('fRppKelas', r.kelas || 'Semua Kelas', true) + '</div>' +
        '</div>' +
        '<div class="lms-form-grid-2">' +
          '<div class="lms-field"><label>Tanggal</label><input type="date" id="fRppTgl" value="' + lmsEsc(r.tanggal || lmsTodayStr()) + '"></div>' +
          '<div class="lms-field"><label>Pertemuan Ke & Alokasi Waktu</label><div style="display:flex;gap:6px;"><input type="text" id="fRppPertemuan" placeholder="Pertemuan 1" value="' + lmsEsc(r.pertemuan || '1') + '" style="width:45%;"><input type="text" id="fRppAlokasi" placeholder="2 x 45 Menit" value="' + lmsEsc(r.alokasi || '2 x 45 Menit') + '" style="width:55%;"></div></div>' +
        '</div>' +
        '<div class="lms-field"><label>Kompetensi Dasar / Tujuan Pembelajaran *</label><textarea id="fRppTujuan" rows="2" placeholder="Peserta didik mampu memahami dan mempraktikkan...">' + lmsEsc(r.tujuan || '') + '</textarea></div>' +
        '<div class="lms-field"><label>Kegiatan Pendahuluan</label><textarea id="fRppPendahuluan" rows="2" placeholder="Salam, doa bersama, apersepsi, penyampaian tujuan...">' + lmsEsc(r.pendahuluan || '') + '</textarea></div>' +
        '<div class="lms-field"><label>Kegiatan Inti</label><textarea id="fRppInti" rows="3" placeholder="Pemaparan materi, diskusi kelompok, praktik langsung...">' + lmsEsc(r.inti || '') + '</textarea></div>' +
        '<div class="lms-field"><label>Kegiatan Penutup</label><textarea id="fRppPenutup" rows="2" placeholder="Refleksi, kesimpulan, doa penutup...">' + lmsEsc(r.penutup || '') + '</textarea></div>' +
        '<div class="lms-field"><label>Asesmen / Penilaian</label><textarea id="fRppAsesmen" rows="2" placeholder="Tes tulis, penilaian praktik/unjuk kerja, observasi sikap...">' + lmsEsc(r.asesmen || '') + '</textarea></div>' +
        '<div class="lms-field"><label>Lampiran File RPP (PDF/Word - Opsional)</label><input type="file" id="fRppFile" accept=".pdf,.doc,.docx,image/*" onchange="prosesFileDipilihLms(this, \'fRppFilePrev\')"><div id="fRppFilePrev">' + (r.fileUrl ? '<small style="color:#059669;">📎 Tersimpan: ' + lmsEsc(r.fileName || 'File') + '</small>' : '') + '</div></div>' +
      '</div>';

    document.getElementById('modalLmsSubFoot').innerHTML =
      '<button type="button" class="lms-btn lms-btn-outline" onclick="tutupLmsSubModal()">Batal</button>' +
      '<button type="button" id="btnSimpanRpp" class="lms-btn lms-btn-primary" onclick="simpanLmsRpp(\'' + lmsEsc(editId || '') + '\')">💾 Simpan RPP</button>';
    document.getElementById('modalLmsSub').classList.remove('hidden');
  }

  async function simpanLmsRpp(editId) {
    var judul = document.getElementById('fRppJudul').value.trim();
    if (!judul) { lmsToast('Judul RPP wajib diisi.', 'err'); return; }
    var btn = document.getElementById('btnSimpanRpp');
    if (btn) { btn.disabled = true; btn.textContent = '⏳ Menyimpan...'; }

    try {
      var prevObj = editId ? (LMS_STATE.rpp.filter(function (x) { return x.id === editId; })[0] || {}) : {};
      var fileUrl = prevObj.fileUrl || '';
      var fileName = prevObj.fileName || '';
      if (LMS_TEMP_FILE) {
        var up = await uploadFileLmsKeCloud(LMS_TEMP_FILE, 'rpp');
        fileUrl = up.url;
        fileName = up.name;
      }

      var item = {
        id: editId || lmsUid('RPP'),
        judul: judul,
        mapel: document.getElementById('fRppMapel').value.trim() || 'PAI',
        kelas: document.getElementById('fRppKelas').value || 'Semua Kelas',
        tanggal: document.getElementById('fRppTgl').value || lmsTodayStr(),
        pertemuan: document.getElementById('fRppPertemuan').value.trim() || '1',
        alokasi: document.getElementById('fRppAlokasi').value.trim() || '2 x 45 Menit',
        tujuan: document.getElementById('fRppTujuan').value.trim(),
        pendahuluan: document.getElementById('fRppPendahuluan').value.trim(),
        inti: document.getElementById('fRppInti').value.trim(),
        penutup: document.getElementById('fRppPenutup').value.trim(),
        asesmen: document.getElementById('fRppAsesmen').value.trim(),
        fileUrl: fileUrl,
        fileName: fileName,
        updatedAt: new Date().toISOString()
      };

      if (editId) {
        LMS_STATE.rpp = LMS_STATE.rpp.map(function (x) { return x.id === editId ? item : x; });
      } else {
        LMS_STATE.rpp.unshift(item);
      }
      await lmsSaveKeyToCloud('rpp', LMS_STATE.rpp, 'Daftar RPP Modul Ajar');
      tutupLmsSubModal();
      renderAdminPembelajaran(false);
      lmsToast('✅ RPP berhasil disimpan!', 'ok');
    } catch (e) {
      lmsToast('Gagal simpan RPP: ' + e.message, 'err');
    } finally {
      if (btn) { btn.disabled = false; btn.textContent = '💾 Simpan RPP'; }
    }
  }

  function previewCetakRpp(rppId) {
    var r = LMS_STATE.rpp.filter(function (x) { return x.id === rppId; })[0];
    if (!r) return;
    var namaSekolah = (document.getElementById('adminSchool') ? document.getElementById('adminSchool').textContent : '') || 'S I I P Sekolah';
    var printContent =
      '<div id="rppPrintArea" style="font-family:serif;color:#000;line-height:1.55;font-size:13px;">' +
        '<div style="text-align:center;border-bottom:2px solid #000;padding-bottom:8px;margin-bottom:14px;">' +
          '<div style="font-size:15px;font-weight:bold;text-transform:uppercase;">RENCANA PELAKSANAAN PEMBELAJARAN (RPP)</div>' +
          '<div style="font-size:13px;font-weight:bold;">' + lmsEsc(namaSekolah) + '</div>' +
        '</div>' +
        '<table style="width:100%;border-collapse:collapse;margin-bottom:14px;font-size:12.5px;">' +
          '<tr><td style="width:160px;padding:3px 0;"><b>Judul / Topik</b></td><td>: ' + lmsEsc(r.judul) + '</td></tr>' +
          '<tr><td style="padding:3px 0;"><b>Mata Pelajaran</b></td><td>: ' + lmsEsc(r.mapel) + '</td></tr>' +
          '<tr><td style="padding:3px 0;"><b>Kelas / Tingkat</b></td><td>: ' + lmsEsc(r.kelas) + '</td></tr>' +
          '<tr><td style="padding:3px 0;"><b>Pertemuan / Tanggal</b></td><td>: Pertemuan ke-' + lmsEsc(r.pertemuan || '1') + ' (' + lmsEsc(r.tanggal || '-') + ')</td></tr>' +
          '<tr><td style="padding:3px 0;"><b>Alokasi Waktu</b></td><td>: ' + lmsEsc(r.alokasi || '-') + '</td></tr>' +
        '</table>' +
        '<div style="margin-bottom:10px;"><b>A. Tujuan Pembelajaran:</b><div style="white-space:pre-line;margin-top:3px;">' + lmsEsc(r.tujuan || '-') + '</div></div>' +
        '<div style="margin-bottom:10px;"><b>B. Langkah-Langkah Kegiatan Pembelajaran:</b>' +
          '<div style="margin-top:4px;padding-left:10px;"><b>1. Pendahuluan:</b><div style="white-space:pre-line;">' + lmsEsc(r.pendahuluan || '-') + '</div></div>' +
          '<div style="margin-top:6px;padding-left:10px;"><b>2. Kegiatan Inti:</b><div style="white-space:pre-line;">' + lmsEsc(r.inti || '-') + '</div></div>' +
          '<div style="margin-top:6px;padding-left:10px;"><b>3. Penutup:</b><div style="white-space:pre-line;">' + lmsEsc(r.penutup || '-') + '</div></div>' +
        '</div>' +
        '<div style="margin-bottom:10px;"><b>C. Asesmen / Penilaian:</b><div style="white-space:pre-line;margin-top:3px;">' + lmsEsc(r.asesmen || '-') + '</div></div>' +
        (r.fileUrl ? '<div style="margin-top:10px;"><a href="' + lmsEsc(r.fileUrl) + '" target="_blank" class="lms-btn lms-btn-outline lms-btn-sm">📎 Buka Lampiran File RPP</a></div>' : '') +
      '</div>';

    document.getElementById('modalLmsSubTitle').textContent = '🖨️ Pratinjau RPP';
    document.getElementById('modalLmsSubBody').innerHTML = printContent;
    document.getElementById('modalLmsSubFoot').innerHTML =
      '<button type="button" class="lms-btn lms-btn-outline" onclick="tutupLmsSubModal()">Tutup</button>' +
      '<button type="button" class="lms-btn lms-btn-primary" onclick="cetakAreaRpp()">🖨️ Cetak / Simpan PDF</button>';
    document.getElementById('modalLmsSub').classList.remove('hidden');
  }

  function cetakAreaRpp() {
    var area = document.getElementById('rppPrintArea');
    if (!area) return;
    var win = window.open('', '_blank', 'width=820,height=900');
    if (!win) { window.print(); return; }
    win.document.write('<html><head><title>Cetak RPP</title><style>body{padding:24px;font-family:"Times New Roman",serif;}</style></head><body>' + area.innerHTML + '<script>window.onload=function(){window.print();}</script></body></html>');
    win.document.close();
  }

  // --- SUB-TAB 3: MATERI PEMBELAJARAN ---
  function renderAdminLmsMateri() {
    var list = LMS_STATE.materi.slice().sort(function (a, b) {
      return String(b.tanggal || '').localeCompare(String(a.tanggal || ''));
    });

    var h = '<div class="lms-admin-toolbar">' +
      '<div>' +
        '<h4 style="margin:0;font-size:15px;font-weight:800;">📖 Kelola Materi Pembelajaran Siswa</h4>' +
        '<div style="font-size:12px;color:var(--muted);">Unggah materi teks, PDF, gambar, atau video pembelajaran untuk siswa.</div>' +
      '</div>' +
      '<button type="button" class="lms-btn lms-btn-primary lms-btn-sm" onclick="bukaFormLmsMateri()">➕ Tambah Materi</button>' +
    '</div>';

    if (list.length === 0) {
      h += '<div class="lms-empty">Belum ada materi pembelajaran. Klik <b>"+ Tambah Materi"</b> untuk membagikan materi ke siswa.</div>';
    } else {
      h += '<div class="lms-table-wrap"><table class="lms-table">' +
        '<thead><tr><th>Tanggal</th><th>Judul & Mapel</th><th>Kelas & Tipe</th><th>Dibaca Siswa</th><th>Aksi</th></tr></thead><tbody>';
      list.forEach(function (m) {
        var readCount = 0;
        Object.keys(LMS_STATE.allStudentSubs).forEach(function (nis) {
          var sub = LMS_STATE.allStudentSubs[nis];
          if (sub && Array.isArray(sub.readMateriIds) && sub.readMateriIds.indexOf(m.id) !== -1) readCount++;
        });
        h += '<tr>' +
          '<td style="white-space:nowrap;">' + lmsEsc(m.tanggal || '-') + '</td>' +
          '<td><b>' + lmsEsc(m.judul) + '</b><br><span class="lms-tag lms-tag-blue">' + lmsEsc(m.mapel || 'PAI') + '</span></td>' +
          '<td><span class="lms-tag lms-tag-purple">' + lmsEsc(m.tipe || 'Teks') + '</span><br><span style="font-size:11.5px;color:var(--muted);">' + lmsEsc(m.kelas || 'Semua Kelas') + '</span></td>' +
          '<td><span class="lms-tag lms-tag-green">👁️ ' + readCount + ' siswa</span></td>' +
          '<td style="white-space:nowrap;">' +
            '<button type="button" class="lms-btn lms-btn-outline lms-btn-sm" onclick="bukaDetailMateriSiswa(\'' + lmsEsc(m.id) + '\')">👁️</button> ' +
            '<button type="button" class="lms-btn lms-btn-outline lms-btn-sm" onclick="bukaFormLmsMateri(\'' + lmsEsc(m.id) + '\')">✏️</button> ' +
            '<button type="button" class="lms-btn lms-btn-danger lms-btn-sm" onclick="hapusItemLms(\'materi\', \'' + lmsEsc(m.id) + '\')">🗑️</button>' +
          '</td>' +
        '</tr>';
      });
      h += '</tbody></table></div>';
    }
    return h;
  }

  function bukaFormLmsMateri(editId) {
    buatElemenModalPembelajaranSiswa();
    LMS_TEMP_FILE = null;
    var m = editId ? (LMS_STATE.materi.filter(function (x) { return x.id === editId; })[0] || {}) : {};
    document.getElementById('modalLmsSubTitle').textContent = editId ? '✏️ Edit Materi Pembelajaran' : '📖 Tambah Materi Baru';
    document.getElementById('modalLmsSubBody').innerHTML =
      '<div class="lms-form-grid">' +
        '<div class="lms-field"><label>Judul Materi *</label><input type="text" id="fMatJudul" placeholder="Contoh: Rangkuman Sejarah Dakwah Nabi di Madinah" value="' + lmsEsc(m.judul || '') + '"></div>' +
        '<div class="lms-form-grid-2">' +
          '<div class="lms-field"><label>Mata Pelajaran</label><input type="text" id="fMatMapel" value="' + lmsEsc(m.mapel || 'PAI & Budi Pekerti') + '"></div>' +
          '<div class="lms-field"><label>Target Kelas</label>' + buatSelectKelasHtml('fMatKelas', m.kelas || 'Semua Kelas', true) + '</div>' +
        '</div>' +
        '<div class="lms-form-grid-2">' +
          '<div class="lms-field"><label>Tanggal</label><input type="date" id="fMatTgl" value="' + lmsEsc(m.tanggal || lmsTodayStr()) + '"></div>' +
          '<div class="lms-field"><label>Tipe Konten</label><select id="fMatTipe">' +
            ['Teks / Artikel', 'PDF / Dokumen', 'Gambar', 'Video YouTube / Link'].map(function (tp) {
              return '<option value="' + tp + '"' + (m.tipe === tp ? ' selected' : '') + '>' + tp + '</option>';
            }).join('') +
          '</select></div>' +
        '</div>' +
        '<div class="lms-field"><label>Isi / Ringkasan Materi Belajar</label><textarea id="fMatIsi" rows="5" placeholder="Tulis poin materi, dalil, atau penjelasan untuk siswa...">' + lmsEsc(m.isi || '') + '</textarea></div>' +
        '<div class="lms-field"><label>Tautan URL Video YouTube / File Eksternal (Opsional)</label><input type="url" id="fMatUrl" placeholder="https://youtube.com/watch?v=... atau link Google Drive" value="' + lmsEsc(m.fileUrl && m.fileUrl.indexOf('data:') !== 0 ? m.fileUrl : '') + '"></div>' +
        '<div class="lms-field"><label>Atau Unggah File Materi (PDF / Gambar / Dokumen)</label><input type="file" id="fMatFile" accept="image/*,.pdf,.doc,.docx,.ppt,.pptx" onchange="prosesFileDipilihLms(this, \'fMatFilePrev\')"><div id="fMatFilePrev">' + (m.fileUrl ? '<small style="color:#059669;">📎 Lampiran aktif: ' + lmsEsc(m.fileName || 'File') + '</small>' : '') + '</div></div>' +
      '</div>';

    document.getElementById('modalLmsSubFoot').innerHTML =
      '<button type="button" class="lms-btn lms-btn-outline" onclick="tutupLmsSubModal()">Batal</button>' +
      '<button type="button" id="btnSimpanMateri" class="lms-btn lms-btn-primary" onclick="simpanLmsMateri(\'' + lmsEsc(editId || '') + '\')">💾 Simpan Materi</button>';
    document.getElementById('modalLmsSub').classList.remove('hidden');
  }

  async function simpanLmsMateri(editId) {
    var judul = document.getElementById('fMatJudul').value.trim();
    if (!judul) { lmsToast('Judul materi wajib diisi.', 'err'); return; }
    var btn = document.getElementById('btnSimpanMateri');
    if (btn) { btn.disabled = true; btn.textContent = '⏳ Menyimpan...'; }

    try {
      var prevObj = editId ? (LMS_STATE.materi.filter(function (x) { return x.id === editId; })[0] || {}) : {};
      var urlInput = document.getElementById('fMatUrl').value.trim();
      var fileUrl = urlInput || prevObj.fileUrl || '';
      var fileName = prevObj.fileName || '';
      if (LMS_TEMP_FILE) {
        var up = await uploadFileLmsKeCloud(LMS_TEMP_FILE, 'materi');
        fileUrl = up.url;
        fileName = up.name;
      }

      var item = {
        id: editId || lmsUid('MAT'),
        judul: judul,
        mapel: document.getElementById('fMatMapel').value.trim() || 'PAI',
        kelas: document.getElementById('fMatKelas').value || 'Semua Kelas',
        tanggal: document.getElementById('fMatTgl').value || lmsTodayStr(),
        tipe: document.getElementById('fMatTipe').value || 'Teks / Artikel',
        isi: document.getElementById('fMatIsi').value.trim(),
        fileUrl: fileUrl,
        fileName: fileName,
        updatedAt: new Date().toISOString()
      };

      if (editId) {
        LMS_STATE.materi = LMS_STATE.materi.map(function (x) { return x.id === editId ? item : x; });
      } else {
        LMS_STATE.materi.unshift(item);
      }
      await lmsSaveKeyToCloud('materi', LMS_STATE.materi, 'Daftar Materi Pembelajaran');
      tutupLmsSubModal();
      renderAdminPembelajaran(false);
      lmsToast('✅ Materi pembelajaran disimpan!', 'ok');
    } catch (e) {
      lmsToast('Gagal simpan materi: ' + e.message, 'err');
    } finally {
      if (btn) { btn.disabled = false; btn.textContent = '💾 Simpan Materi'; }
    }
  }

  // --- SUB-TAB 4: TUGAS & PENILAIAN TUGAS SISWA ---
  function renderAdminLmsTugas() {
    if (ADMIN_TUGAS_VIEW === 'nilai' && ADMIN_SELECTED_TUGAS_ID) {
      return renderAdminPenilaianTugas(ADMIN_SELECTED_TUGAS_ID);
    }

    var list = LMS_STATE.tugas.slice().sort(function (a, b) {
      return String(b.tanggal || '').localeCompare(String(a.tanggal || ''));
    });

    var h = '<div class="lms-admin-toolbar">' +
      '<div>' +
        '<h4 style="margin:0;font-size:15px;font-weight:800;">📝 Kelola Tugas & Penilaian Tugas Siswa</h4>' +
        '<div style="font-size:12px;color:var(--muted);">Buat penugasan harian, periksa jawaban siswa, beri nilai & ekspor ke Excel.</div>' +
      '</div>' +
      '<button type="button" class="lms-btn lms-btn-primary lms-btn-sm" onclick="bukaFormLmsTugas()">➕ Buat Tugas Baru</button>' +
    '</div>';

    if (list.length === 0) {
      h += '<div class="lms-empty">Belum ada tugas yang dibuat. Klik <b>"+ Buat Tugas Baru"</b> untuk memberi tugas ke siswa.</div>';
    } else {
      h += '<div class="lms-table-wrap"><table class="lms-table">' +
        '<thead><tr><th>Judul Tugas & Mapel</th><th>Kelas & Deadline</th><th>Pengumpulan</th><th>Status</th><th>Aksi</th></tr></thead><tbody>';
      list.forEach(function (t) {
        var totalSub = 0, gradedSub = 0;
        Object.keys(LMS_STATE.allStudentSubs).forEach(function (nis) {
          var s = LMS_STATE.allStudentSubs[nis];
          if (s && s.tugasSub && s.tugasSub[t.id]) {
            totalSub++;
            if (s.tugasSub[t.id].status === 'Dinilai') gradedSub++;
          }
        });
        h += '<tr>' +
          '<td><b>' + lmsEsc(t.judul) + '</b><br><span class="lms-tag lms-tag-blue">' + lmsEsc(t.mapel || 'PAI') + '</span></td>' +
          '<td><b>' + lmsEsc(t.kelas || 'Semua Kelas') + '</b><div style="font-size:11.5px;color:#dc2626;">⏰ ' + lmsEsc(t.deadline || '-') + '</div></td>' +
          '<td><span class="lms-tag lms-tag-purple">📥 ' + totalSub + ' Kumpul</span><br><span style="font-size:11px;color:#059669;">✅ ' + gradedSub + ' Dinilai</span></td>' +
          '<td><span class="lms-tag ' + (t.status === 'Ditutup' ? 'lms-tag-slate' : 'lms-tag-green') + '">' + lmsEsc(t.status || 'Aktif') + '</span></td>' +
          '<td style="white-space:nowrap;">' +
            '<button type="button" class="lms-btn lms-btn-success lms-btn-sm" onclick="bukaPenilaianTugas(\'' + lmsEsc(t.id) + '\')">📊 Periksa & Nilai</button> ' +
            '<button type="button" class="lms-btn lms-btn-outline lms-btn-sm" onclick="bukaFormLmsTugas(\'' + lmsEsc(t.id) + '\')">✏️</button> ' +
            '<button type="button" class="lms-btn lms-btn-danger lms-btn-sm" onclick="hapusItemLms(\'tugas\', \'' + lmsEsc(t.id) + '\')">🗑️</button>' +
          '</td>' +
        '</tr>';
      });
      h += '</tbody></table></div>';
    }
    return h;
  }

  function bukaFormLmsTugas(editId) {
    buatElemenModalPembelajaranSiswa();
    LMS_TEMP_FILE = null;
    var t = editId ? (LMS_STATE.tugas.filter(function (x) { return x.id === editId; })[0] || {}) : {};
    document.getElementById('modalLmsSubTitle').textContent = editId ? '✏️ Edit Tugas Siswa' : '📝 Buat Tugas Baru';
    document.getElementById('modalLmsSubBody').innerHTML =
      '<div class="lms-form-grid">' +
        '<div class="lms-field"><label>Judul Tugas *</label><input type="text" id="fTugasJudul" placeholder="Contoh: Resume Hikmah Sholat Berjamaah" value="' + lmsEsc(t.judul || '') + '"></div>' +
        '<div class="lms-form-grid-2">' +
          '<div class="lms-field"><label>Mata Pelajaran</label><input type="text" id="fTugasMapel" value="' + lmsEsc(t.mapel || 'PAI & Budi Pekerti') + '"></div>' +
          '<div class="lms-field"><label>Target Kelas</label>' + buatSelectKelasHtml('fTugasKelas', t.kelas || 'Semua Kelas', true) + '</div>' +
        '</div>' +
        '<div class="lms-form-grid-2">' +
          '<div class="lms-field"><label>Tanggal Pemberian</label><input type="date" id="fTugasTgl" value="' + lmsEsc(t.tanggal || lmsTodayStr()) + '"></div>' +
          '<div class="lms-field"><label>Batas Kumpul (Deadline)</label><input type="date" id="fTugasDeadline" value="' + lmsEsc(t.deadline || lmsTodayStr()) + '"></div>' +
        '</div>' +
        '<div class="lms-form-grid-2">' +
          '<div class="lms-field"><label>Nilai Maksimal</label><input type="number" id="fTugasMax" value="' + lmsEsc(t.maxSkor || 100) + '"></div>' +
          '<div class="lms-field"><label>Status</label><select id="fTugasStatus"><option value="Aktif"' + (t.status !== 'Ditutup' ? ' selected' : '') + '>Aktif (Buka Pengumpulan)</option><option value="Ditutup"' + (t.status === 'Ditutup' ? ' selected' : '') + '>Ditutup</option></select></div>' +
        '</div>' +
        '<div class="lms-field"><label>Instruksi / Soal Tugas *</label><textarea id="fTugasInstruksi" rows="4" placeholder="Jelaskan tugas yang harus dikerjakan siswa...">' + lmsEsc(t.instruksi || '') + '</textarea></div>' +
        '<div class="lms-field"><label>Lampiran Soal (PDF / Gambar - Opsional)</label><input type="file" id="fTugasFile" accept="image/*,.pdf,.doc,.docx" onchange="prosesFileDipilihLms(this, \'fTugasFilePrev\')"><div id="fTugasFilePrev">' + (t.fileUrl ? '<small style="color:#059669;">📎 Lampiran aktif: ' + lmsEsc(t.fileName || 'File') + '</small>' : '') + '</div></div>' +
      '</div>';

    document.getElementById('modalLmsSubFoot').innerHTML =
      '<button type="button" class="lms-btn lms-btn-outline" onclick="tutupLmsSubModal()">Batal</button>' +
      '<button type="button" id="btnSimpanTugas" class="lms-btn lms-btn-primary" onclick="simpanLmsTugas(\'' + lmsEsc(editId || '') + '\')">💾 Simpan Tugas</button>';
    document.getElementById('modalLmsSub').classList.remove('hidden');
  }

  async function simpanLmsTugas(editId) {
    var judul = document.getElementById('fTugasJudul').value.trim();
    if (!judul) { lmsToast('Judul tugas wajib diisi.', 'err'); return; }
    var btn = document.getElementById('btnSimpanTugas');
    if (btn) { btn.disabled = true; btn.textContent = '⏳ Menyimpan...'; }

    try {
      var prevObj = editId ? (LMS_STATE.tugas.filter(function (x) { return x.id === editId; })[0] || {}) : {};
      var fileUrl = prevObj.fileUrl || '';
      var fileName = prevObj.fileName || '';
      if (LMS_TEMP_FILE) {
        var up = await uploadFileLmsKeCloud(LMS_TEMP_FILE, 'tugas_soal');
        fileUrl = up.url;
        fileName = up.name;
      }

      var item = {
        id: editId || lmsUid('TGS'),
        judul: judul,
        mapel: document.getElementById('fTugasMapel').value.trim() || 'PAI',
        kelas: document.getElementById('fTugasKelas').value || 'Semua Kelas',
        tanggal: document.getElementById('fTugasTgl').value || lmsTodayStr(),
        deadline: document.getElementById('fTugasDeadline').value || '',
        maxSkor: parseInt(document.getElementById('fTugasMax').value, 10) || 100,
        status: document.getElementById('fTugasStatus').value || 'Aktif',
        instruksi: document.getElementById('fTugasInstruksi').value.trim(),
        fileUrl: fileUrl,
        fileName: fileName,
        updatedAt: new Date().toISOString()
      };

      if (editId) {
        LMS_STATE.tugas = LMS_STATE.tugas.map(function (x) { return x.id === editId ? item : x; });
      } else {
        LMS_STATE.tugas.unshift(item);
      }
      await lmsSaveKeyToCloud('tugas', LMS_STATE.tugas, 'Daftar Tugas Siswa');
      tutupLmsSubModal();
      renderAdminPembelajaran(false);
      lmsToast('✅ Tugas berhasil disimpan!', 'ok');
    } catch (e) {
      lmsToast('Gagal simpan tugas: ' + e.message, 'err');
    } finally {
      if (btn) { btn.disabled = false; btn.textContent = '💾 Simpan Tugas'; }
    }
  }

  function bukaPenilaianTugas(tugasId) {
    ADMIN_SELECTED_TUGAS_ID = tugasId;
    ADMIN_TUGAS_VIEW = 'nilai';
    renderAdminPembelajaran(false);
  }

  function renderAdminPenilaianTugas(tugasId) {
    var t = LMS_STATE.tugas.filter(function (x) { return x.id === tugasId; })[0];
    if (!t) {
      ADMIN_TUGAS_VIEW = 'list';
      return renderAdminLmsTugas();
    }

    var filterKelas = (document.getElementById('lmsNilaiTugasKelas') ? document.getElementById('lmsNilaiTugasKelas').value : '') || '';
    var filterStatus = (document.getElementById('lmsNilaiTugasStatus') ? document.getElementById('lmsNilaiTugasStatus').value : '') || '';

    // Gabungkan daftar siswa target dengan submission yang ada
    var rowsMap = {};
    (LMS_STATE.allStudents || []).forEach(function (s) {
      if (kelasMatches(t.kelas, s.kelas)) {
        rowsMap[String(s.nis)] = { nis: String(s.nis), nama: s.nama, kelas: s.kelas, sub: null };
      }
    });
    Object.keys(LMS_STATE.allStudentSubs).forEach(function (nis) {
      var st = LMS_STATE.allStudentSubs[nis];
      if (st && st.tugasSub && st.tugasSub[tugasId]) {
        if (!rowsMap[nis]) rowsMap[nis] = { nis: nis, nama: st.nama || nis, kelas: st.kelas || '-', sub: null };
        rowsMap[nis].sub = st.tugasSub[tugasId];
      }
    });

    var rows = Object.keys(rowsMap).map(function (k) { return rowsMap[k]; }).filter(function (r) {
      if (filterKelas && r.kelas !== filterKelas) return false;
      if (filterStatus === 'kumpul' && !r.sub) return false;
      if (filterStatus === 'belum_kumpul' && r.sub) return false;
      if (filterStatus === 'belum_nilai' && (!r.sub || r.sub.status === 'Dinilai')) return false;
      if (filterStatus === 'dinilai' && (!r.sub || r.sub.status !== 'Dinilai')) return false;
      return true;
    }).sort(function (a, b) {
      var subDiff = (b.sub ? 1 : 0) - (a.sub ? 1 : 0);
      if (subDiff !== 0) return subDiff;
      return String(a.kelas).localeCompare(String(b.kelas)) || String(a.nama).localeCompare(String(b.nama));
    });

    var kelasOpts = ['<option value="">Semua Kelas</option>'];
    getDaftarKelasTersedia().forEach(function (k) {
      if (kelasMatches(t.kelas, k)) {
        kelasOpts.push('<option value="' + lmsEsc(k) + '"' + (filterKelas === k ? ' selected' : '') + '>' + lmsEsc(k) + '</option>');
      }
    });

    var h = '<div class="lms-admin-toolbar">' +
      '<div>' +
        '<button type="button" class="lms-btn lms-btn-outline lms-btn-sm" onclick="setAdminTugasView(\'list\')" style="margin-bottom:6px;">⬅️ Kembali ke Daftar Tugas</button>' +
        '<h4 style="margin:0;font-size:15px;font-weight:800;">📊 Penilaian Tugas: ' + lmsEsc(t.judul) + '</h4>' +
        '<div style="font-size:12px;color:var(--muted);">Target: ' + lmsEsc(t.kelas) + ' • Skor Maks: ' + (t.maxSkor || 100) + '</div>' +
      '</div>' +
      '<div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center;">' +
        '<select id="lmsNilaiTugasKelas" onchange="renderAdminPembelajaran(false)" style="padding:6px 10px;border:1px solid var(--border);border-radius:8px;font-size:12px;">' + kelasOpts.join('') + '</select>' +
        '<select id="lmsNilaiTugasStatus" onchange="renderAdminPembelajaran(false)" style="padding:6px 10px;border:1px solid var(--border);border-radius:8px;font-size:12px;">' +
          '<option value="">Semua Status (' + rows.length + ')</option>' +
          '<option value="kumpul"' + (filterStatus === 'kumpul' ? ' selected' : '') + '>Sudah Kumpul</option>' +
          '<option value="belum_nilai"' + (filterStatus === 'belum_nilai' ? ' selected' : '') + '>Perlu Dinilai</option>' +
          '<option value="dinilai"' + (filterStatus === 'dinilai' ? ' selected' : '') + '>Sudah Dinilai</option>' +
          '<option value="belum_kumpul"' + (filterStatus === 'belum_kumpul' ? ' selected' : '') + '>Belum Kumpul</option>' +
        '</select>' +
        '<button type="button" class="lms-btn lms-btn-success lms-btn-sm" onclick="eksporNilaiTugasExcel(\'' + lmsEsc(t.id) + '\')">📥 Export Excel</button>' +
      '</div>' +
    '</div>';

    if (rows.length === 0) {
      h += '<div class="lms-empty">Tidak ada data siswa sesuai filter.</div>';
    } else {
      h += '<div class="lms-table-wrap"><table class="lms-table">' +
        '<thead><tr><th>Siswa</th><th>Jawaban & Lampiran</th><th>Status & Nilai</th><th>Aksi Penilaian</th></tr></thead><tbody>';
      rows.forEach(function (r) {
        var sub = r.sub;
        var stHtml = '<span class="lms-tag lms-tag-slate">Belum Kumpul</span>';
        if (sub) {
          if (sub.status === 'Dinilai') stHtml = '<span class="lms-tag lms-tag-green">✅ Nilai: ' + lmsEsc(sub.nilai) + '</span>';
          else if (sub.status === 'Revisi') stHtml = '<span class="lms-tag lms-tag-red">⚠️ Revisi</span>';
          else stHtml = '<span class="lms-tag lms-tag-amber">⏳ Menunggu Nilai</span>';
        }
        h += '<tr>' +
          '<td><b>' + lmsEsc(r.nama) + '</b><div style="font-size:11px;color:var(--muted);">NIS: ' + lmsEsc(r.nis) + ' • ' + lmsEsc(r.kelas) + '</div></td>' +
          '<td>' + (sub ? (
            '<div style="font-size:12px;max-width:300px;white-space:pre-line;">' + lmsEsc((sub.jawabanText || '-').slice(0, 180)) + '</div>' +
            (sub.fileUrl ? '<div style="margin-top:4px;"><a href="' + lmsEsc(sub.fileUrl) + '" target="_blank" class="lms-btn lms-btn-outline lms-btn-sm">📎 ' + lmsEsc(sub.fileName || 'Lihat Bukti') + '</a></div>' : '')
          ) : '<span style="color:var(--muted);font-size:11.5px;">Belum ada jawaban</span>') + '</td>' +
          '<td>' + stHtml + (sub && sub.feedback ? '<div style="font-size:11px;color:#059669;margin-top:3px;">💬 ' + lmsEsc(sub.feedback) + '</div>' : '') + '</td>' +
          '<td style="white-space:nowrap;">' +
            '<button type="button" class="lms-btn lms-btn-primary lms-btn-sm" onclick="bukaModalBeriNilaiTugas(\'' + lmsEsc(t.id) + '\', \'' + lmsEsc(r.nis) + '\')">✏️ Beri Nilai</button>' +
          '</td>' +
        '</tr>';
      });
      h += '</tbody></table></div>';
    }
    return h;
  }

  function findStudentInfoByNis(nis) {
    var s = (LMS_STATE.allStudents || []).filter(function (x) { return String(x.nis) === String(nis); })[0];
    var sub = LMS_STATE.allStudentSubs[String(nis)];
    return {
      nama: (s && s.nama) || (sub && sub.nama) || String(nis),
      kelas: (s && s.kelas) || (sub && sub.kelas) || '-'
    };
  }

  function bukaModalBeriNilaiTugas(tugasId, nis) {
    buatElemenModalPembelajaranSiswa();
    var t = LMS_STATE.tugas.filter(function (x) { return x.id === tugasId; })[0] || {};
    var st = LMS_STATE.allStudentSubs[nis];
    var sub = (st && st.tugasSub && st.tugasSub[tugasId]) || {};
    var info = findStudentInfoByNis(nis);
    var nama = info.nama;
    var kelas = info.kelas;

    document.getElementById('modalLmsSubTitle').textContent = '✏️ Nilai Tugas: ' + nama;
    document.getElementById('modalLmsSubBody').innerHTML =
      '<div style="background:#f8fafc;border:1px solid #cbd5e1;padding:12px;border-radius:12px;margin-bottom:14px;">' +
        '<div style="font-size:12px;color:#64748b;"><b>Siswa:</b> ' + lmsEsc(nama) + ' (' + lmsEsc(nis) + ' • ' + lmsEsc(kelas) + ')</div>' +
        '<div style="font-size:12.5px;margin-top:6px;white-space:pre-line;"><b>Jawaban Siswa:</b><br>' + lmsEsc(sub.jawabanText || '(Tidak mengisi teks / belum mengumpulkan)') + '</div>' +
        (sub.fileUrl ? '<div style="margin-top:8px;"><a href="' + lmsEsc(sub.fileUrl) + '" target="_blank" class="lms-btn lms-btn-outline lms-btn-sm">📎 Buka Lampiran Siswa (' + lmsEsc(sub.fileName || 'File') + ')</a></div>' : '') +
      '</div>' +
      '<div class="lms-form-grid">' +
        '<div class="lms-form-grid-2">' +
          '<div class="lms-field"><label>Nilai Angka (0 – ' + (t.maxSkor || 100) + ') *</label><input type="number" id="fNilaiTugasAngka" min="0" max="' + (t.maxSkor || 100) + '" value="' + lmsEsc(sub.nilai !== undefined ? sub.nilai : '') + '" placeholder="Contoh: 90"></div>' +
          '<div class="lms-field"><label>Status Penilaian</label><select id="fNilaiTugasStatus"><option value="Dinilai"' + (sub.status !== 'Revisi' ? ' selected' : '') + '>Dinilai (Selesai)</option><option value="Revisi"' + (sub.status === 'Revisi' ? ' selected' : '') + '>Perlu Revisi</option></select></div>' +
        '</div>' +
        '<div class="lms-field"><label>Catatan / Feedback Guru</label><textarea id="fNilaiTugasFeedback" rows="3" placeholder="Contoh: Bagus sekali, pertahankan ketelitiannya!">' + lmsEsc(sub.feedback || '') + '</textarea></div>' +
      '</div>';

    document.getElementById('modalLmsSubFoot').innerHTML =
      '<button type="button" class="lms-btn lms-btn-outline" onclick="tutupLmsSubModal()">Batal</button>' +
      '<button type="button" class="lms-btn lms-btn-success" onclick="simpanNilaiTugasAdmin(\'' + lmsEsc(tugasId) + '\', \'' + lmsEsc(nis) + '\')">💾 Simpan Nilai</button>';
    document.getElementById('modalLmsSub').classList.remove('hidden');
  }

  async function simpanNilaiTugasAdmin(tugasId, nis) {
    var info = findStudentInfoByNis(nis);
    var nama = info.nama;
    var kelas = info.kelas;
    var nilai = document.getElementById('fNilaiTugasAngka').value;
    var status = document.getElementById('fNilaiTugasStatus').value || 'Dinilai';
    var feedback = document.getElementById('fNilaiTugasFeedback').value.trim();

    if (status === 'Dinilai' && (nilai === '' || isNaN(parseFloat(nilai)))) {
      lmsToast('Mohon masukkan nilai angka.', 'err');
      return;
    }

    await lmsSaveStudentSub(nis, function (sub) {
      if (!sub.nama) sub.nama = nama;
      if (!sub.kelas) sub.kelas = kelas;
      var cur = sub.tugasSub[tugasId] || {};
      sub.tugasSub[tugasId] = Object.assign({}, cur, {
        nilai: nilai !== '' ? parseFloat(nilai) : '',
        status: status,
        feedback: feedback,
        gradedAt: new Date().toISOString()
      });
      return sub;
    });

    tutupLmsSubModal();
    renderAdminPembelajaran(false);
    lmsToast('✅ Nilai tugas ' + nama + ' tersimpan!', 'ok');
  }

  function eksporNilaiTugasExcel(tugasId) {
    if (typeof window.XLSX === 'undefined') { lmsToast('Komponen Excel belum siap.', 'err'); return; }
    var t = LMS_STATE.tugas.filter(function (x) { return x.id === tugasId; })[0];
    if (!t) return;

    var rows = [['REKAP PENILAIAN TUGAS SISWA'], ['Judul Tugas: ' + t.judul, 'Mapel: ' + t.mapel, 'Target Kelas: ' + t.kelas], []];
    rows.push(['No', 'NIS', 'Nama Siswa', 'Kelas', 'Status', 'Nilai', 'Catatan Guru', 'Waktu Kumpul']);

    var allList = [];
    (LMS_STATE.allStudents || []).forEach(function (s, idx) {
      if (kelasMatches(t.kelas, s.kelas)) {
        var st = LMS_STATE.allStudentSubs[String(s.nis)];
        var sub = (st && st.tugasSub && st.tugasSub[tugasId]) || null;
        allList.push([
          allList.length + 1, s.nis, s.nama, s.kelas,
          sub ? (sub.status || 'Menunggu') : 'Belum Kumpul',
          sub && sub.nilai !== undefined && sub.nilai !== '' ? sub.nilai : '-',
          sub ? (sub.feedback || '-') : '-',
          sub && sub.submittedAt ? sub.submittedAt.slice(0, 16).replace('T', ' ') : '-'
        ]);
      }
    });
    rows = rows.concat(allList);

    var wb = window.XLSX.utils.book_new();
    var ws = window.XLSX.utils.aoa_to_sheet(rows);
    ws['!cols'] = [{ wch: 5 }, { wch: 14 }, { wch: 28 }, { wch: 14 }, { wch: 16 }, { wch: 10 }, { wch: 30 }, { wch: 18 }];
    window.XLSX.utils.book_append_sheet(wb, ws, 'Nilai Tugas');
    var fn = 'Nilai_Tugas_' + t.judul.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 30) + '.xlsx';
    if (typeof window.unduhFileUniversal === 'function') {
      window.unduhFileUniversal(wb, fn, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    } else {
      window.XLSX.writeFile(wb, fn);
    }
  }

  // --- SUB-TAB 5: TES / ULANGAN HARIAN & PENILAIAN ---
  function renderAdminLmsTes() {
    if (ADMIN_TES_VIEW === 'soal' && ADMIN_SELECTED_TES_ID) {
      return renderAdminKelolaSoalTes(ADMIN_SELECTED_TES_ID);
    }
    if (ADMIN_TES_VIEW === 'nilai' && ADMIN_SELECTED_TES_ID) {
      return renderAdminPenilaianTes(ADMIN_SELECTED_TES_ID);
    }

    var list = LMS_STATE.tes.slice().sort(function (a, b) {
      return String(b.tanggal || '').localeCompare(String(a.tanggal || ''));
    });

    var h = '<div class="lms-admin-toolbar">' +
      '<div>' +
        '<h4 style="margin:0;font-size:15px;font-weight:800;">🎯 Kelola Tes / Ulangan Harian & Penilaian Siswa</h4>' +
        '<div style="font-size:12px;color:var(--muted);">Buat paket soal PG & Esai, aktifkan ujian, periksa jawaban esai & rekap nilai otomatis.</div>' +
      '</div>' +
      '<button type="button" class="lms-btn lms-btn-primary lms-btn-sm" onclick="bukaFormLmsTes()">➕ Buat Ulangan Baru</button>' +
    '</div>';

    if (list.length === 0) {
      h += '<div class="lms-empty">Belum ada paket ulangan harian / tes siswa. Klik <b>"+ Buat Ulangan Baru"</b> untuk membuat.</div>';
    } else {
      h += '<div class="lms-table-wrap"><table class="lms-table">' +
        '<thead><tr><th>Judul Ulangan & Mapel</th><th>Kelas & Durasi</th><th>Soal & Peserta</th><th>Status</th><th>Aksi</th></tr></thead><tbody>';
      list.forEach(function (t) {
        var soalCount = Array.isArray(t.soal) ? t.soal.length : 0;
        var pesertaCount = 0;
        Object.keys(LMS_STATE.allStudentSubs).forEach(function (nis) {
          var s = LMS_STATE.allStudentSubs[nis];
          if (s && s.tesSub && s.tesSub[t.id]) pesertaCount++;
        });
        h += '<tr>' +
          '<td><b>' + lmsEsc(t.judul) + '</b><br><span class="lms-tag lms-tag-blue">' + lmsEsc(t.mapel || 'PAI') + '</span></td>' +
          '<td><b>' + lmsEsc(t.kelas || 'Semua Kelas') + '</b><div style="font-size:11.5px;color:var(--muted);">⏱️ ' + (t.durasi || 30) + ' mnt • KKM ' + (t.kkm || 75) + '</div></td>' +
          '<td><span class="lms-tag lms-tag-purple">❓ ' + soalCount + ' Soal</span> <span class="lms-tag lms-tag-green">👥 ' + pesertaCount + ' Peserta</span></td>' +
          '<td><span class="lms-tag ' + (t.status === 'Aktif' ? 'lms-tag-green' : t.status === 'Ditutup' ? 'lms-tag-red' : 'lms-tag-slate') + '">' + lmsEsc(t.status || 'Aktif') + '</span></td>' +
          '<td style="white-space:nowrap;">' +
            '<button type="button" class="lms-btn lms-btn-primary lms-btn-sm" onclick="bukaKelolaSoalTes(\'' + lmsEsc(t.id) + '\')">⚙️ Soal</button> ' +
            '<button type="button" class="lms-btn lms-btn-success lms-btn-sm" onclick="bukaPenilaianTes(\'' + lmsEsc(t.id) + '\')">📊 Hasil & Nilai</button> ' +
            '<button type="button" class="lms-btn lms-btn-outline lms-btn-sm" onclick="bukaFormLmsTes(\'' + lmsEsc(t.id) + '\')">✏️</button> ' +
            '<button type="button" class="lms-btn lms-btn-danger lms-btn-sm" onclick="hapusItemLms(\'tes\', \'' + lmsEsc(t.id) + '\')">🗑️</button>' +
          '</td>' +
        '</tr>';
      });
      h += '</tbody></table></div>';
    }
    return h;
  }

  function bukaFormLmsTes(editId) {
    buatElemenModalPembelajaranSiswa();
    var t = editId ? (LMS_STATE.tes.filter(function (x) { return x.id === editId; })[0] || {}) : {};
    document.getElementById('modalLmsSubTitle').textContent = editId ? '✏️ Edit Paket Ulangan Harian' : '🎯 Buat Ulangan Harian Baru';
    document.getElementById('modalLmsSubBody').innerHTML =
      '<div class="lms-form-grid">' +
        '<div class="lms-field"><label>Judul Ulangan Harian / Tes *</label><input type="text" id="fTesJudul" placeholder="Contoh: Ulangan Harian Bab 1 - Sholat & Thaharah" value="' + lmsEsc(t.judul || '') + '"></div>' +
        '<div class="lms-form-grid-2">' +
          '<div class="lms-field"><label>Mata Pelajaran</label><input type="text" id="fTesMapel" value="' + lmsEsc(t.mapel || 'PAI & Budi Pekerti') + '"></div>' +
          '<div class="lms-field"><label>Target Kelas</label>' + buatSelectKelasHtml('fTesKelas', t.kelas || 'Semua Kelas', true) + '</div>' +
        '</div>' +
        '<div class="lms-form-grid-2">' +
          '<div class="lms-field"><label>Tanggal Pelaksanaan</label><input type="date" id="fTesTgl" value="' + lmsEsc(t.tanggal || lmsTodayStr()) + '"></div>' +
          '<div class="lms-field"><label>Durasi Pengerjaan (Menit)</label><input type="number" id="fTesDurasi" min="5" max="180" value="' + lmsEsc(t.durasi || 30) + '"></div>' +
        '</div>' +
        '<div class="lms-form-grid-2">' +
          '<div class="lms-field"><label>KKM (Batas Tuntas)</label><input type="number" id="fTesKkm" min="0" max="100" value="' + lmsEsc(t.kkm || 75) + '"></div>' +
          '<div class="lms-field"><label>Status Ujian</label><select id="fTesStatus">' +
            '<option value="Aktif"' + (t.status === 'Aktif' || !t.status ? ' selected' : '') + '>Aktif (Siswa Bisa Kerjakan)</option>' +
            '<option value="Draft"' + (t.status === 'Draft' ? ' selected' : '') + '>Draft (Disembunyikan)</option>' +
            '<option value="Ditutup"' + (t.status === 'Ditutup' ? ' selected' : '') + '>Ditutup</option>' +
          '</select></div>' +
        '</div>' +
        '<div class="lms-form-grid-2">' +
          '<div class="lms-field"><label>Tampilkan Pembahasan ke Siswa?</label><select id="fTesTampilNilai"><option value="YA"' + (t.tampilNilai !== false ? ' selected' : '') + '>Ya, Tampilkan Detail</option><option value="TIDAK"' + (t.tampilNilai === false ? ' selected' : '') + '>Hanya Tampilkan Skor</option></select></div>' +
          '<div class="lms-field"><label>Acak Urutan Soal?</label><select id="fTesAcak"><option value="TIDAK"' + (!t.acakSoal ? ' selected' : '') + '>Tidak (Berurutan)</option><option value="YA"' + (t.acakSoal ? ' selected' : '') + '>Ya, Acak Soal</option></select></div>' +
        '</div>' +
      '</div>';

    document.getElementById('modalLmsSubFoot').innerHTML =
      '<button type="button" class="lms-btn lms-btn-outline" onclick="tutupLmsSubModal()">Batal</button>' +
      '<button type="button" class="lms-btn lms-btn-primary" onclick="simpanLmsTes(\'' + lmsEsc(editId || '') + '\')">💾 Simpan Ulangan</button>';
    document.getElementById('modalLmsSub').classList.remove('hidden');
  }

  async function simpanLmsTes(editId) {
    var judul = document.getElementById('fTesJudul').value.trim();
    if (!judul) { lmsToast('Judul ulangan wajib diisi.', 'err'); return; }

    var prevObj = editId ? (LMS_STATE.tes.filter(function (x) { return x.id === editId; })[0] || {}) : {};
    var item = {
      id: editId || lmsUid('TES'),
      judul: judul,
      mapel: document.getElementById('fTesMapel').value.trim() || 'PAI',
      kelas: document.getElementById('fTesKelas').value || 'Semua Kelas',
      tanggal: document.getElementById('fTesTgl').value || lmsTodayStr(),
      durasi: parseInt(document.getElementById('fTesDurasi').value, 10) || 30,
      kkm: parseInt(document.getElementById('fTesKkm').value, 10) || 75,
      status: document.getElementById('fTesStatus').value || 'Aktif',
      tampilNilai: document.getElementById('fTesTampilNilai').value !== 'TIDAK',
      acakSoal: document.getElementById('fTesAcak').value === 'YA',
      soal: Array.isArray(prevObj.soal) ? prevObj.soal : [],
      updatedAt: new Date().toISOString()
    };

    if (editId) {
      LMS_STATE.tes = LMS_STATE.tes.map(function (x) { return x.id === editId ? item : x; });
    } else {
      LMS_STATE.tes.unshift(item);
    }

    await lmsSaveKeyToCloud('tes', LMS_STATE.tes, 'Daftar Paket Ulangan Harian');
    tutupLmsSubModal();
    if (!editId) {
      ADMIN_SELECTED_TES_ID = item.id;
      ADMIN_TES_VIEW = 'soal';
    }
    renderAdminPembelajaran(false);
    lmsToast('✅ Paket ulangan berhasil disimpan!', 'ok');
  }

  function bukaKelolaSoalTes(tesId) {
    ADMIN_SELECTED_TES_ID = tesId;
    ADMIN_TES_VIEW = 'soal';
    renderAdminPembelajaran(false);
  }

  function renderAdminKelolaSoalTes(tesId) {
    var tes = LMS_STATE.tes.filter(function (x) { return x.id === tesId; })[0];
    if (!tes) {
      ADMIN_TES_VIEW = 'list';
      return renderAdminLmsTes();
    }
    var soalList = Array.isArray(tes.soal) ? tes.soal : [];

    var h = '<div class="lms-admin-toolbar">' +
      '<div>' +
        '<button type="button" class="lms-btn lms-btn-outline lms-btn-sm" onclick="setAdminTesView(\'list\')" style="margin-bottom:6px;">⬅️ Kembali ke Daftar Ulangan</button>' +
        '<h4 style="margin:0;font-size:15px;font-weight:800;">⚙️ Kelola Bank Soal: ' + lmsEsc(tes.judul) + ' (' + soalList.length + ' Soal)</h4>' +
      '</div>' +
      '<div style="display:flex;gap:6px;flex-wrap:wrap;">' +
        '<button type="button" class="lms-btn lms-btn-outline lms-btn-sm" onclick="bukaModalImportSoalCepat(\'' + lmsEsc(tes.id) + '\')">⚡ Import Soal Cepat</button>' +
        '<button type="button" class="lms-btn lms-btn-primary lms-btn-sm" onclick="bukaFormSoalTes(\'' + lmsEsc(tes.id) + '\', \'\')">➕ Tambah Soal</button>' +
      '</div>' +
    '</div>';

    if (soalList.length === 0) {
      h += '<div class="lms-empty">Belum ada soal di ulangan ini. Klik <b>"+ Tambah Soal"</b> atau gunakan <b>"⚡ Import Soal Cepat"</b>.</div>';
    } else {
      h += '<div class="lms-card-list">';
      soalList.forEach(function (q, idx) {
        h += '<div class="lms-card">' +
          '<div class="lms-card-top">' +
            '<div style="font-size:13.5px;font-weight:700;color:var(--text);"><b>' + (idx + 1) + '.</b> ' + lmsEsc(q.pertanyaan) + '</div>' +
            '<span class="lms-tag lms-tag-purple">' + (q.tipe === 'esai' ? 'Esai' : 'Pilihan Ganda') + ' (' + (q.poin || 10) + ' Poin)</span>' +
          '</div>';
        if (q.tipe !== 'esai') {
          h += '<div style="font-size:12px;color:var(--muted);margin:6px 0;display:grid;grid-template-columns:repeat(auto-fit,minmax(180px,1fr));gap:4px;">' +
            ['A', 'B', 'C', 'D', 'E'].map(function (o) {
              if (!q['opsi' + o]) return '';
              var isKey = String(q.kunci).toUpperCase() === o;
              return '<div style="' + (isKey ? 'color:#059669;font-weight:700;' : '') + '">' + o + '. ' + lmsEsc(q['opsi' + o]) + (isKey ? ' ✓' : '') + '</div>';
            }).join('') +
          '</div>';
        } else if (q.kunci) {
          h += '<div style="font-size:11.5px;color:#059669;margin:4px 0;"><b>Rubrik/Kunci Esai:</b> ' + lmsEsc(q.kunci) + '</div>';
        }
        h += '<div class="lms-card-actions">' +
          '<button type="button" class="lms-btn lms-btn-outline lms-btn-sm" onclick="bukaFormSoalTes(\'' + lmsEsc(tes.id) + '\', \'' + lmsEsc(q.id) + '\')">✏️ Edit</button>' +
          '<button type="button" class="lms-btn lms-btn-danger lms-btn-sm" onclick="hapusSoalTes(\'' + lmsEsc(tes.id) + '\', \'' + lmsEsc(q.id) + '\')">🗑️ Hapus</button>' +
        '</div></div>';
      });
      h += '</div>';
    }
    return h;
  }

  function bukaFormSoalTes(tesId, soalId) {
    buatElemenModalPembelajaranSiswa();
    var tes = LMS_STATE.tes.filter(function (x) { return x.id === tesId; })[0];
    if (!tes) return;
    var q = soalId ? ((tes.soal || []).filter(function (x) { return x.id === soalId; })[0] || {}) : {};
    var tipe = q.tipe || 'pg';

    document.getElementById('modalLmsSubTitle').textContent = soalId ? '✏️ Edit Soal' : '➕ Tambah Soal Baru';
    document.getElementById('modalLmsSubBody').innerHTML =
      '<div class="lms-form-grid">' +
        '<div class="lms-form-grid-2">' +
          '<div class="lms-field"><label>Tipe Soal</label><select id="fSoalTipe" onchange="toggleFormTipeSoal(this.value)"><option value="pg"' + (tipe === 'pg' ? ' selected' : '') + '>Pilihan Ganda (Auto-Grade)</option><option value="esai"' + (tipe === 'esai' ? ' selected' : '') + '>Esai / Uraian</option></select></div>' +
          '<div class="lms-field"><label>Bobot Poin</label><input type="number" id="fSoalPoin" min="1" value="' + lmsEsc(q.poin || 10) + '"></div>' +
        '</div>' +
        '<div class="lms-field"><label>Pertanyaan / Teks Soal *</label><textarea id="fSoalTanya" rows="3" placeholder="Ketik soal ulangan di sini...">' + lmsEsc(q.pertanyaan || '') + '</textarea></div>' +
        '<div id="boxFormSoalPg" style="display:' + (tipe === 'pg' ? 'grid' : 'none') + ';gap:8px;">' +
          '<div class="lms-form-grid-2">' +
            '<div class="lms-field"><label>Opsi A *</label><input type="text" id="fSoalA" value="' + lmsEsc(q.opsiA || '') + '"></div>' +
            '<div class="lms-field"><label>Opsi B *</label><input type="text" id="fSoalB" value="' + lmsEsc(q.opsiB || '') + '"></div>' +
          '</div>' +
          '<div class="lms-form-grid-2">' +
            '<div class="lms-field"><label>Opsi C</label><input type="text" id="fSoalC" value="' + lmsEsc(q.opsiC || '') + '"></div>' +
            '<div class="lms-field"><label>Opsi D</label><input type="text" id="fSoalD" value="' + lmsEsc(q.opsiD || '') + '"></div>' +
          '</div>' +
          '<div class="lms-form-grid-2">' +
            '<div class="lms-field"><label>Opsi E (Opsional)</label><input type="text" id="fSoalE" value="' + lmsEsc(q.opsiE || '') + '"></div>' +
            '<div class="lms-field"><label>Kunci Jawaban Benar</label><select id="fSoalKunciPg">' +
              ['A', 'B', 'C', 'D', 'E'].map(function (o) {
                return '<option value="' + o + '"' + (String(q.kunci).toUpperCase() === o ? ' selected' : '') + '>' + o + '</option>';
              }).join('') +
            '</select></div>' +
          '</div>' +
        '</div>' +
        '<div id="boxFormSoalEsai" style="display:' + (tipe === 'esai' ? 'block' : 'none') + ';">' +
          '<div class="lms-field"><label>Pedoman / Kunci Jawaban Esai (Opsional, untuk pegangan guru)</label><textarea id="fSoalKunciEsai" rows="2">' + lmsEsc(q.kunci || '') + '</textarea></div>' +
        '</div>' +
      '</div>';

    document.getElementById('modalLmsSubFoot').innerHTML =
      '<button type="button" class="lms-btn lms-btn-outline" onclick="tutupLmsSubModal()">Batal</button>' +
      '<button type="button" class="lms-btn lms-btn-primary" onclick="simpanSoalTes(\'' + lmsEsc(tesId) + '\', \'' + lmsEsc(soalId || '') + '\')">💾 Simpan Soal</button>';
    document.getElementById('modalLmsSub').classList.remove('hidden');
  }

  function toggleFormTipeSoal(val) {
    var pg = document.getElementById('boxFormSoalPg');
    var es = document.getElementById('boxFormSoalEsai');
    if (pg) pg.style.display = (val === 'pg') ? 'grid' : 'none';
    if (es) es.style.display = (val === 'esai') ? 'block' : 'none';
  }

  async function simpanSoalTes(tesId, soalId) {
    var tes = LMS_STATE.tes.filter(function (x) { return x.id === tesId; })[0];
    if (!tes) return;
    var tipe = document.getElementById('fSoalTipe').value || 'pg';
    var tanya = document.getElementById('fSoalTanya').value.trim();
    if (!tanya) { lmsToast('Pertanyaan soal wajib diisi.', 'err'); return; }

    var qObj = {
      id: soalId || lmsUid('Q'),
      tipe: tipe,
      poin: parseFloat(document.getElementById('fSoalPoin').value) || 10,
      pertanyaan: tanya,
      opsiA: tipe === 'pg' ? document.getElementById('fSoalA').value.trim() : '',
      opsiB: tipe === 'pg' ? document.getElementById('fSoalB').value.trim() : '',
      opsiC: tipe === 'pg' ? document.getElementById('fSoalC').value.trim() : '',
      opsiD: tipe === 'pg' ? document.getElementById('fSoalD').value.trim() : '',
      opsiE: tipe === 'pg' ? document.getElementById('fSoalE').value.trim() : '',
      kunci: tipe === 'pg' ? document.getElementById('fSoalKunciPg').value : document.getElementById('fSoalKunciEsai').value.trim()
    };

    if (!Array.isArray(tes.soal)) tes.soal = [];
    if (soalId) {
      tes.soal = tes.soal.map(function (x) { return x.id === soalId ? qObj : x; });
    } else {
      tes.soal.push(qObj);
    }

    await lmsSaveKeyToCloud('tes', LMS_STATE.tes, 'Daftar Paket Ulangan Harian');
    tutupLmsSubModal();
    renderAdminPembelajaran(false);
    lmsToast('✅ Soal berhasil disimpan!', 'ok');
  }

  async function hapusSoalTes(tesId, soalId) {
    if (!confirm('Hapus soal ini?')) return;
    var tes = LMS_STATE.tes.filter(function (x) { return x.id === tesId; })[0];
    if (!tes) return;
    tes.soal = (tes.soal || []).filter(function (x) { return x.id !== soalId; });
    await lmsSaveKeyToCloud('tes', LMS_STATE.tes, 'Daftar Paket Ulangan Harian');
    renderAdminPembelajaran(false);
    lmsToast('Soal dihapus.', 'ok');
  }

  function bukaModalImportSoalCepat(tesId) {
    buatElemenModalPembelajaranSiswa();
    document.getElementById('modalLmsSubTitle').textContent = '⚡ Import Soal Cepat (Copy-Paste Teks)';
    document.getElementById('modalLmsSubBody').innerHTML =
      '<div style="font-size:12px;color:#334155;background:#eff6ff;padding:10px;border-radius:10px;border:1px solid #bfdbfe;margin-bottom:10px;">' +
        '<b>Format Contoh (pisahkan tiap soal dengan baris kosong):</b><pre style="margin:6px 0 0;font-size:11px;white-space:pre-wrap;">1. Rukun Islam berjumlah berapa?\nA. 3\nB. 4\nC. 5\nD. 6\nKUNCI: C</pre>' +
      '</div>' +
      '<div class="lms-field"><label>Tempel Daftar Soal di Sini</label><textarea id="fImportSoalBulk" rows="9" placeholder="Tempel soal pilihan ganda di sini..."></textarea></div>';
    document.getElementById('modalLmsSubFoot').innerHTML =
      '<button type="button" class="lms-btn lms-btn-outline" onclick="tutupLmsSubModal()">Batal</button>' +
      '<button type="button" class="lms-btn lms-btn-primary" onclick="prosesImportSoalCepat(\'' + lmsEsc(tesId) + '\')">⚡ Proses & Tambahkan Soal</button>';
    document.getElementById('modalLmsSub').classList.remove('hidden');
  }

  async function prosesImportSoalCepat(tesId) {
    var raw = (document.getElementById('fImportSoalBulk').value || '').trim();
    if (!raw) return;
    var tes = LMS_STATE.tes.filter(function (x) { return x.id === tesId; })[0];
    if (!tes) return;

    var blocks = raw.split(/\n\s*\n/);
    var added = 0;
    if (!Array.isArray(tes.soal)) tes.soal = [];

    blocks.forEach(function (blk) {
      var lines = blk.split('\n').map(function (l) { return l.trim(); }).filter(Boolean);
      if (!lines.length) return;
      var qObj = { id: lmsUid('Q'), tipe: 'pg', poin: 10, pertanyaan: '', opsiA: '', opsiB: '', opsiC: '', opsiD: '', opsiE: '', kunci: 'A' };
      var tanyaLines = [];
      lines.forEach(function (ln) {
        var mOpt = ln.match(/^([A-Ea-e])[.)]\s*(.+)$/);
        var mKey = ln.match(/^(?:KUNCI|JAWABAN|KEY)\s*[:=]\s*([A-Ea-e])/i);
        if (mKey) {
          qObj.kunci = mKey[1].toUpperCase();
        } else if (mOpt) {
          qObj['opsi' + mOpt[1].toUpperCase()] = mOpt[2].trim();
        } else {
          tanyaLines.push(ln.replace(/^\d+[.)]\s*/, ''));
        }
      });
      qObj.pertanyaan = tanyaLines.join('\n').trim();
      if (qObj.pertanyaan) {
        if (!qObj.opsiA && !qObj.opsiB) {
          qObj.tipe = 'esai';
          qObj.kunci = '';
        }
        tes.soal.push(qObj);
        added++;
      }
    });

    if (added > 0) {
      await lmsSaveKeyToCloud('tes', LMS_STATE.tes, 'Daftar Paket Ulangan Harian');
      tutupLmsSubModal();
      renderAdminPembelajaran(false);
      lmsToast('✅ Berhasil mengimpor ' + added + ' soal!', 'ok');
    } else {
      lmsToast('Tidak ada soal valid yang terbaca.', 'err');
    }
  }

  function bukaPenilaianTes(tesId) {
    ADMIN_SELECTED_TES_ID = tesId;
    ADMIN_TES_VIEW = 'nilai';
    renderAdminPembelajaran(false);
  }

  function renderAdminPenilaianTes(tesId) {
    var tes = LMS_STATE.tes.filter(function (x) { return x.id === tesId; })[0];
    if (!tes) {
      ADMIN_TES_VIEW = 'list';
      return renderAdminLmsTes();
    }

    var filterKelas = (document.getElementById('lmsNilaiTesKelas') ? document.getElementById('lmsNilaiTesKelas').value : '') || '';

    var rowsMap = {};
    (LMS_STATE.allStudents || []).forEach(function (s) {
      if (kelasMatches(tes.kelas, s.kelas)) {
        rowsMap[String(s.nis)] = { nis: String(s.nis), nama: s.nama, kelas: s.kelas, res: null };
      }
    });
    Object.keys(LMS_STATE.allStudentSubs).forEach(function (nis) {
      var st = LMS_STATE.allStudentSubs[nis];
      if (st && st.tesSub && st.tesSub[tesId]) {
        if (!rowsMap[nis]) rowsMap[nis] = { nis: nis, nama: st.nama || nis, kelas: st.kelas || '-', res: null };
        rowsMap[nis].res = st.tesSub[tesId];
      }
    });

    var rows = Object.keys(rowsMap).map(function (k) { return rowsMap[k]; }).filter(function (r) {
      if (filterKelas && r.kelas !== filterKelas) return false;
      return true;
    }).sort(function (a, b) {
      return ((b.res ? 1 : 0) - (a.res ? 1 : 0)) || String(a.kelas).localeCompare(String(b.kelas)) || String(a.nama).localeCompare(String(b.nama));
    });

    var kelasOpts = ['<option value="">Semua Kelas</option>'];
    getDaftarKelasTersedia().forEach(function (k) {
      if (kelasMatches(tes.kelas, k)) {
        kelasOpts.push('<option value="' + lmsEsc(k) + '"' + (filterKelas === k ? ' selected' : '') + '>' + lmsEsc(k) + '</option>');
      }
    });

    var h = '<div class="lms-admin-toolbar">' +
      '<div>' +
        '<button type="button" class="lms-btn lms-btn-outline lms-btn-sm" onclick="setAdminTesView(\'list\')" style="margin-bottom:6px;">⬅️ Kembali ke Daftar Ulangan</button>' +
        '<h4 style="margin:0;font-size:15px;font-weight:800;">📊 Hasil & Penilaian Tes: ' + lmsEsc(tes.judul) + '</h4>' +
        '<div style="font-size:12px;color:var(--muted);">KKM: ' + (tes.kkm || 75) + ' • Target: ' + lmsEsc(tes.kelas) + '</div>' +
      '</div>' +
      '<div style="display:flex;gap:6px;flex-wrap:wrap;">' +
        '<select id="lmsNilaiTesKelas" onchange="renderAdminPembelajaran(false)" style="padding:6px 10px;border:1px solid var(--border);border-radius:8px;font-size:12px;">' + kelasOpts.join('') + '</select>' +
        '<button type="button" class="lms-btn lms-btn-success lms-btn-sm" onclick="eksporNilaiTesExcel(\'' + lmsEsc(tes.id) + '\')">📥 Export Excel</button>' +
      '</div>' +
    '</div>';

    if (rows.length === 0) {
      h += '<div class="lms-empty">Belum ada siswa di target kelas ini.</div>';
    } else {
      h += '<div class="lms-table-wrap"><table class="lms-table">' +
        '<thead><tr><th>Siswa</th><th>Skor PG / Esai</th><th>Nilai Akhir</th><th>Status</th><th>Aksi</th></tr></thead><tbody>';
      rows.forEach(function (r) {
        var res = r.res;
        var kkm = parseFloat(tes.kkm) || 75;
        var passed = res && res.finalNilai >= kkm;
        h += '<tr>' +
          '<td><b>' + lmsEsc(r.nama) + '</b><div style="font-size:11px;color:var(--muted);">NIS: ' + lmsEsc(r.nis) + ' • ' + lmsEsc(r.kelas) + '</div></td>' +
          '<td>' + (res ? ('PG: <b>' + res.pgScore + '</b> • Esai: <b>' + (res.esaiScore || 0) + '</b> / ' + res.maxScore) : '-') + '</td>' +
          '<td>' + (res ? ('<b style="font-size:15px;color:' + (passed ? '#059669' : '#d97706') + ';">' + res.finalNilai + '</b>') : '-') + '</td>' +
          '<td>' + (res ? ('<span class="lms-tag ' + (res.status === 'Dinilai' ? (passed ? 'lms-tag-green' : 'lms-tag-amber') : 'lms-tag-purple') + '">' + lmsEsc(res.status) + '</span>') : '<span class="lms-tag lms-tag-slate">Belum Mengerjakan</span>') + '</td>' +
          '<td style="white-space:nowrap;">' +
            (res ? (
              '<button type="button" class="lms-btn lms-btn-primary lms-btn-sm" onclick="bukaKoreksiTesSiswa(\'' + lmsEsc(tes.id) + '\', \'' + lmsEsc(r.nis) + '\')">✏️ Koreksi / Detail</button> ' +
              '<button type="button" class="lms-btn lms-btn-danger lms-btn-sm" onclick="resetUjianSiswa(\'' + lmsEsc(tes.id) + '\', \'' + lmsEsc(r.nis) + '\')">🔄 Reset</button>'
            ) : '<span style="font-size:11px;color:var(--muted);">-</span>') +
          '</td>' +
        '</tr>';
      });
      h += '</tbody></table></div>';
    }
    return h;
  }

  function bukaKoreksiTesSiswa(tesId, nis) {
    buatElemenModalPembelajaranSiswa();
    var tes = LMS_STATE.tes.filter(function (x) { return x.id === tesId; })[0];
    var st = LMS_STATE.allStudentSubs[nis];
    var res = st && st.tesSub && st.tesSub[tesId];
    if (!tes || !res) return;

    var h = '<div style="background:#f8fafc;border:1px solid #cbd5e1;padding:12px;border-radius:12px;margin-bottom:12px;">' +
      '<b>Siswa:</b> ' + lmsEsc(st.nama || nis) + ' (' + lmsEsc(st.kelas || '-') + ') • <b>Nilai Saat Ini:</b> ' + res.finalNilai +
    '</div>';

    (tes.soal || []).forEach(function (q, i) {
      var ans = res.answers ? res.answers[q.id] : '';
      var poin = parseFloat(q.poin) || 10;
      if (q.tipe === 'esai') {
        var curEsai = (res.esaiScores && res.esaiScores[q.id] !== undefined) ? res.esaiScores[q.id] : 0;
        h += '<div style="border:1.5px solid #c4b5fd;background:#faf5ff;border-radius:11px;padding:12px;margin-bottom:10px;">' +
          '<div><b>' + (i + 1) + '. [ESAI • Maks ' + poin + ' Poin] ' + lmsEsc(q.pertanyaan) + '</b></div>' +
          '<div style="background:#fff;padding:8px 10px;border-radius:8px;border:1px solid #e2e8f0;margin:6px 0;font-size:12.5px;white-space:pre-line;">' + lmsEsc(ans || '(Kosong)') + '</div>' +
          (q.kunci ? '<div style="font-size:11.5px;color:#059669;margin-bottom:6px;">Kunci/Rubrik: ' + lmsEsc(q.kunci) + '</div>' : '') +
          '<div class="lms-field"><label>Beri Poin Esai Ini (0 – ' + poin + '):</label>' +
            '<input type="number" class="lms-koreksi-esai-input" data-soal-id="' + lmsEsc(q.id) + '" min="0" max="' + poin + '" step="0.5" value="' + curEsai + '" style="max-width:160px;">' +
          '</div>' +
        '</div>';
      } else {
        var isRight = ans && String(ans).toUpperCase() === String(q.kunci || '').toUpperCase();
        h += '<div style="border:1px solid #e2e8f0;border-radius:10px;padding:10px;margin-bottom:8px;font-size:12.5px;">' +
          '<b>' + (i + 1) + '. [PG] ' + lmsEsc(q.pertanyaan) + '</b><br>' +
          'Jawaban Siswa: <b>' + lmsEsc(ans || '-') + '</b> ' +
          (isRight ? '<span class="lms-tag lms-tag-green">✓ Benar (+' + poin + ')</span>' : '<span class="lms-tag lms-tag-red">✕ Salah (Kunci: ' + lmsEsc(q.kunci) + ')</span>') +
        '</div>';
      }
    });

    h += '<div class="lms-field" style="margin-top:10px;"><label>Catatan / Feedback Guru untuk Siswa</label>' +
      '<textarea id="fKoreksiTesFeedback" rows="2">' + lmsEsc(res.feedback || '') + '</textarea></div>';

    document.getElementById('modalLmsSubTitle').textContent = '✏️ Koreksi Jawaban: ' + (st.nama || nis);
    document.getElementById('modalLmsSubBody').innerHTML = h;
    document.getElementById('modalLmsSubFoot').innerHTML =
      '<button type="button" class="lms-btn lms-btn-outline" onclick="tutupLmsSubModal()">Batal</button>' +
      '<button type="button" class="lms-btn lms-btn-success" onclick="simpanKoreksiTesAdmin(\'' + lmsEsc(tesId) + '\', \'' + lmsEsc(nis) + '\')">💾 Simpan Hasil Koreksi</button>';
    document.getElementById('modalLmsSub').classList.remove('hidden');
  }

  async function simpanKoreksiTesAdmin(tesId, nis) {
    var tes = LMS_STATE.tes.filter(function (x) { return x.id === tesId; })[0];
    if (!tes) return;

    var esaiScores = {};
    var esaiSum = 0;
    document.querySelectorAll('.lms-koreksi-esai-input').forEach(function (inp) {
      var qId = inp.getAttribute('data-soal-id');
      var val = parseFloat(inp.value) || 0;
      esaiScores[qId] = val;
      esaiSum += val;
    });
    var feedback = (document.getElementById('fKoreksiTesFeedback').value || '').trim();

    await lmsSaveStudentSub(nis, function (sub) {
      var cur = sub.tesSub[tesId];
      if (!cur) return sub;
      var totalScore = (parseFloat(cur.pgScore) || 0) + esaiSum;
      var maxScore = parseFloat(cur.maxScore) || 100;
      cur.esaiScores = esaiScores;
      cur.esaiScore = esaiSum;
      cur.totalScore = totalScore;
      cur.finalNilai = maxScore > 0 ? Math.round((totalScore / maxScore) * 100) : 0;
      cur.feedback = feedback;
      cur.status = 'Dinilai';
      cur.gradedAt = new Date().toISOString();
      sub.tesSub[tesId] = cur;
      return sub;
    });

    tutupLmsSubModal();
    renderAdminPembelajaran(false);
    lmsToast('✅ Hasil koreksi ulangan disimpan!', 'ok');
  }

  async function resetUjianSiswa(tesId, nis) {
    if (!confirm('Reset hasil ulangan siswa (NIS: ' + nis + ') agar bisa mengulang dari awal?')) return;
    await lmsSaveStudentSub(nis, function (sub) {
      if (sub.tesSub && sub.tesSub[tesId]) delete sub.tesSub[tesId];
      return sub;
    });
    renderAdminPembelajaran(false);
    lmsToast('Hasil ujian siswa telah direset.', 'ok');
  }

  function eksporNilaiTesExcel(tesId) {
    if (typeof window.XLSX === 'undefined') { lmsToast('Komponen Excel belum siap.', 'err'); return; }
    var tes = LMS_STATE.tes.filter(function (x) { return x.id === tesId; })[0];
    if (!tes) return;

    var kkm = parseFloat(tes.kkm) || 75;
    var rows = [['REKAP NILAI ULANGAN HARIAN / TES SISWA'], ['Judul Tes: ' + tes.judul, 'Mapel: ' + tes.mapel, 'KKM: ' + kkm], []];
    rows.push(['No', 'NIS', 'Nama Siswa', 'Kelas', 'Skor PG', 'Skor Esai', 'Nilai Akhir', 'Keterangan KKM', 'Status']);

    var allRows = [];
    (LMS_STATE.allStudents || []).forEach(function (s) {
      if (kelasMatches(tes.kelas, s.kelas)) {
        var st = LMS_STATE.allStudentSubs[String(s.nis)];
        var res = (st && st.tesSub && st.tesSub[tesId]) || null;
        allRows.push([
          allRows.length + 1, s.nis, s.nama, s.kelas,
          res ? res.pgScore : '-',
          res ? (res.esaiScore || 0) : '-',
          res ? res.finalNilai : '-',
          res ? (res.finalNilai >= kkm ? 'Tuntas' : 'Belum Tuntas') : '-',
          res ? res.status : 'Belum Mengerjakan'
        ]);
      }
    });
    rows = rows.concat(allRows);

    var wb = window.XLSX.utils.book_new();
    var ws = window.XLSX.utils.aoa_to_sheet(rows);
    ws['!cols'] = [{ wch: 5 }, { wch: 14 }, { wch: 28 }, { wch: 14 }, { wch: 10 }, { wch: 10 }, { wch: 12 }, { wch: 16 }, { wch: 22 }];
    window.XLSX.utils.book_append_sheet(wb, ws, 'Nilai Ulangan');
    var fn = 'Nilai_Ulangan_' + tes.judul.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 30) + '.xlsx';
    if (typeof window.unduhFileUniversal === 'function') {
      window.unduhFileUniversal(wb, fn, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    } else {
      window.XLSX.writeFile(wb, fn);
    }
  }

  async function hapusItemLms(kategori, id) {
    if (!confirm('Hapus item ini secara permanen?')) return;
    LMS_STATE[kategori] = (LMS_STATE[kategori] || []).filter(function (x) { return x.id !== id; });
    await lmsSaveKeyToCloud(kategori, LMS_STATE[kategori], 'Data Pembelajaran ' + kategori);
    renderAdminPembelajaran(false);
    lmsToast('Item berhasil dihapus.', 'ok');
  }

  async function muatContohDataPembelajaran() {
    var today = lmsTodayStr();
    LMS_STATE.utama.unshift({
      id: lmsUid('UTM'), tanggal: today, kelas: 'Semua Kelas', mapel: 'PAI & Budi Pekerti', status: 'Aktif',
      judul: 'Keutamaan Sholat Berjamaah & Adab di Masjid',
      tujuan: 'Siswa mampu menjelaskan keutamaan sholat berjamaah 27 derajat serta mempraktikkan adab masuk dan keluar masjid.',
      catatan: 'Pelajari materi ringkasan lalu kerjakan tugas dan ulangan harian!'
    });
    LMS_STATE.rpp.unshift({
      id: lmsUid('RPP'), tanggal: today, kelas: 'Semua Kelas', mapel: 'PAI & Budi Pekerti', pertemuan: '1', alokasi: '2 x 45 Menit',
      judul: 'Modul Ajar: Fiqih Sholat Berjamaah',
      tujuan: 'Peserta didik memahami ketentuan makmum muwafiq dan masbuq dalam sholat berjamaah.',
      pendahuluan: 'Guru membuka dengan salam, tadarus 5 menit, dan mengaitkan materi dengan presensi sholat harian.',
      inti: 'Siswa membaca materi, berdiskusi kasus makmum masbuq, dan mempraktikkan tata cara sholat berjamaah.',
      penutup: 'Refleksi bersama, penugasan resume, dan doa kafaratul majelis.',
      asesmen: 'Penilaian tugas resume dan tes pilihan ganda + esai singkat.'
    });
    LMS_STATE.materi.unshift({
      id: lmsUid('MAT'), tanggal: today, kelas: 'Semua Kelas', mapel: 'PAI & Budi Pekerti', tipe: 'Teks / Artikel',
      judul: 'Panduan Lengkap Sholat Berjamaah & Makmum Masbuq',
      isi: '1. Pengertian Sholat Berjamaah:\nSholat yang dikerjakan secara bersama-sama oleh dua orang atau lebih, terdiri dari imam dan makmum.\n\n2. Keutamaan:\nRasulullah SAW bersabda bahwa sholat berjamaah lebih utama 27 derajat dibanding sholat sendirian.\n\n3. Makmum Masbuq:\nMakmum yang datang terlambat dan tidak sempat membaca Al-Fatihah bersama imam sebelum imam rukuk. Jika sempat rukuk sempurna bersama imam, maka ia terhitung mendapatkan satu rakaat.'
    });
    LMS_STATE.tugas.unshift({
      id: lmsUid('TGS'), tanggal: today, deadline: today, kelas: 'Semua Kelas', mapel: 'PAI & Budi Pekerti', maxSkor: 100, status: 'Aktif',
      judul: 'Tugas Harian: Pengalaman Sholat Berjamaah',
      instruksi: 'Tuliskan 3 hikmah sholat berjamaah yang Anda rasakan hari ini, dan lampirkan foto catatan atau ringkasan jika ada.'
    });
    LMS_STATE.tes.unshift({
      id: lmsUid('TES'), tanggal: today, kelas: 'Semua Kelas', mapel: 'PAI & Budi Pekerti', durasi: 15, kkm: 75, status: 'Aktif', tampilNilai: true, acakSoal: false,
      judul: 'Ulangan Harian 1: Fiqih Sholat Berjamaah',
      soal: [
        { id: 'Q_DEMO_1', tipe: 'pg', poin: 25, pertanyaan: 'Berapakah derajat keutamaan sholat berjamaah dibanding sholat sendirian menurut hadits shahih?', opsiA: '10 derajat', opsiB: '17 derajat', opsiC: '27 derajat', opsiD: '40 derajat', kunci: 'C' },
        { id: 'Q_DEMO_2', tipe: 'pg', poin: 25, pertanyaan: 'Makmum yang datang terlambat saat imam sudah rukuk atau sujud disebut makmum...', opsiA: 'Muwafiq', opsiB: 'Masbuq', opsiC: 'Mufaraqah', opsiD: 'Munfarid', kunci: 'B' },
        { id: 'Q_DEMO_3', tipe: 'pg', poin: 25, pertanyaan: 'Apabila makmum masbuq mendapati imam sedang rukuk dan ia sempat ikut rukuk bersama imam dengan tuma\'ninah, maka rakaat tersebut...', opsiA: 'Tidak dihitung', opsiB: 'Wajib diulang langsung', opsiC: 'Terhitung 1 rakaat sah', opsiD: 'Batal sholatnya', kunci: 'C' },
        { id: 'Q_DEMO_4', tipe: 'esai', poin: 25, pertanyaan: 'Jelaskan secara singkat adab ketika masuk ke dalam masjid!', kunci: 'Mendahulukan kaki kanan, membaca doa masuk masjid, sholat tahiyatul masjid, dan menjaga ketenangan.' }
      ]
    });

    await Promise.all([
      lmsSaveKeyToCloud('utama', LMS_STATE.utama),
      lmsSaveKeyToCloud('rpp', LMS_STATE.rpp),
      lmsSaveKeyToCloud('materi', LMS_STATE.materi),
      lmsSaveKeyToCloud('tugas', LMS_STATE.tugas),
      lmsSaveKeyToCloud('tes', LMS_STATE.tes)
    ]);

    renderAdminPembelajaran(false);
    lmsToast('✨ Contoh data lengkap berhasil dimuat!', 'ok');
  }

  // ============================================================================
  // 7. EXPOSE GLOBAL FUNCTIONS
  // ============================================================================
  window.LMS_STATE = LMS_STATE;
  window.updateBannerPembelajaranSiswa = updateBannerPembelajaranSiswa;
  window.bukaModalPembelajaran = bukaModalPembelajaran;
  window.tutupModalPembelajaran = tutupModalPembelajaran;
  window.tutupLmsSubModal = tutupLmsSubModal;
  window.setSiswaLmsTab = setSiswaLmsTab;
  window.renderSiswaLmsContent = renderSiswaLmsContent;
  window.bukaDetailMateriSiswa = bukaDetailMateriSiswa;
  window.toggleSiswaBacaMateri = toggleSiswaBacaMateri;
  window.bukaFormKumpulTugasSiswa = bukaFormKumpulTugasSiswa;
  window.simpanPengumpulanTugasSiswa = simpanPengumpulanTugasSiswa;
  window.prosesFileDipilihLms = prosesFileDipilihLms;
  window.mulaiUlanganSiswa = mulaiUlanganSiswa;
  window.pindahSoalUjian = pindahSoalUjian;
  window.pilihOpsiUjian = pilihOpsiUjian;
  window.simpanJawabanSoalAktif = simpanJawabanSoalAktif;
  window.submitUlanganSiswa = submitUlanganSiswa;
  window.lihatHasilUlanganSiswa = lihatHasilUlanganSiswa;

  window.renderAdminPembelajaran = renderAdminPembelajaran;
  window.setAdminLmsTab = setAdminLmsTab;
  window.setAdminTugasView = setAdminTugasView;
  window.setAdminTesView = setAdminTesView;
  window.bukaFormLmsUtama = bukaFormLmsUtama;
  window.simpanLmsUtama = simpanLmsUtama;
  window.bukaFormLmsRpp = bukaFormLmsRpp;
  window.simpanLmsRpp = simpanLmsRpp;
  window.previewCetakRpp = previewCetakRpp;
  window.cetakAreaRpp = cetakAreaRpp;
  window.bukaFormLmsMateri = bukaFormLmsMateri;
  window.simpanLmsMateri = simpanLmsMateri;
  window.bukaFormLmsTugas = bukaFormLmsTugas;
  window.simpanLmsTugas = simpanLmsTugas;
  window.bukaPenilaianTugas = bukaPenilaianTugas;
  window.bukaModalBeriNilaiTugas = bukaModalBeriNilaiTugas;
  window.simpanNilaiTugasAdmin = simpanNilaiTugasAdmin;
  window.eksporNilaiTugasExcel = eksporNilaiTugasExcel;
  window.bukaFormLmsTes = bukaFormLmsTes;
  window.simpanLmsTes = simpanLmsTes;
  window.bukaKelolaSoalTes = bukaKelolaSoalTes;
  window.bukaFormSoalTes = bukaFormSoalTes;
  window.toggleFormTipeSoal = toggleFormTipeSoal;
  window.simpanSoalTes = simpanSoalTes;
  window.hapusSoalTes = hapusSoalTes;
  window.bukaModalImportSoalCepat = bukaModalImportSoalCepat;
  window.prosesImportSoalCepat = prosesImportSoalCepat;
  window.bukaPenilaianTes = bukaPenilaianTes;
  window.bukaKoreksiTesSiswa = bukaKoreksiTesSiswa;
  window.simpanKoreksiTesAdmin = simpanKoreksiTesAdmin;
  window.resetUjianSiswa = resetUjianSiswa;
  window.eksporNilaiTesExcel = eksporNilaiTesExcel;
  window.hapusItemLms = hapusItemLms;
  window.muatContohDataPembelajaran = muatContohDataPembelajaran;
})();
