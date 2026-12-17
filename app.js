(function () {
  'use strict';

  var STORAGE_KEYS = {
    GAS_URL: 'talentax_gas_url_v2',
    SESSION: 'talentax_session_v2'
  };

  var DEFAULT_GAS_URL = '';

  // Selaras dengan DIVISI_VALID & KATEGORI_JADWAL_VALID di Code.gs
  var DIVISI_LIST = [
    'Produksi dan K3LH',
    'Pengolahan dan Pengapalan'
  ];

  var KATEGORI_JADWAL_LIST = [
    'Office',
    'CHF dan Pengapalan',
    'Pengawasan Simpang KTA',
    'OB',
    'Driver'
  ];

  var SHIFT_LIST = [
    'Shift I',
    'Shift II',
    'Shift III'
  ];

  var CUTI_UU_LIST = [
    'Cuti Melahirkan / Keguguran',
    'Cuti Menikah',
    'Cuti Khitanan / Baptis Anak',
    'Cuti Pernikahan Anak',
    'Cuti Kematian Keluarga Inti',
    'Cuti Ibadah Keagamaan'
  ];

  var STATE = {
    gasUrl: '',
    user: null,
    dashboard: null,
    activeEmpTab: 'Home',
    activeAdminSection: 'Overview',
    timerInterval: null,
    cameraStream: null,
    capturedPhotoBase64: '',
    currentGeo: null,
    deferredInstallPrompt: null,
    adminMap: null,
    adminMarker: null,
    adminCircle: null,
    empMap: null
  };

  function initApp() {
    STATE.gasUrl = loadGasUrl();
    syncGasConfigUI();
    bindGlobalEvents();
    registerServiceWorker();
    handleShortcutQuery();

    var savedSession = loadSession();
    if (savedSession && savedSession.user_id) {
      STATE.user = savedSession;
      refreshDashboard(savedSession.user_id, true).catch(function () {
        showLoginView();
      });
    } else {
      showLoginView();
    }
  }

  function handleShortcutQuery() {
    try {
      var params = new URLSearchParams(window.location.search);
      var sc = params.get('shortcut');
      if (sc) {
        sessionStorage.setItem('talentax_pending_shortcut', sc);
      }
    } catch (e) {}
  }

  function consumePendingShortcut() {
    try {
      var sc = sessionStorage.getItem('talentax_pending_shortcut');
      if (!sc) return;
      sessionStorage.removeItem('talentax_pending_shortcut');
      setTimeout(function () {
        var att = getActiveAttendance();
        if (sc === 'attendance') {
          openAttendanceModal(att && att.jam_masuk && !att.jam_pulang ? 'pulang' : 'masuk');
        } else if (sc === 'timeoff') {
          openTimeOffModal();
        } else if (sc === 'overtime') {
          openOvertimeModal();
        }
      }, 250);
    } catch (e) {}
  }

  function loadGasUrl() {
    try {
      var saved = localStorage.getItem(STORAGE_KEYS.GAS_URL);
      return (saved && saved.trim()) || DEFAULT_GAS_URL;
    } catch (e) {
      return DEFAULT_GAS_URL;
    }
  }

  function saveGasUrl(url) {
    var clean = String(url || '').trim();
    STATE.gasUrl = clean;
    try {
      localStorage.setItem(STORAGE_KEYS.GAS_URL, clean);
    } catch (e) {}
    syncGasConfigUI();
  }

  function loadSession() {
    try {
      var raw = sessionStorage.getItem(STORAGE_KEYS.SESSION);
      return raw ? JSON.parse(raw) : null;
    } catch (e) {
      return null;
    }
  }

  function saveSession(userObj) {
    STATE.user = userObj;
    try {
      if (userObj) sessionStorage.setItem(STORAGE_KEYS.SESSION, JSON.stringify(userObj));
      else sessionStorage.removeItem(STORAGE_KEYS.SESSION);
    } catch (e) {}
  }

  function syncGasConfigUI() {
    var input = document.getElementById('gasUrlInput');
    var badge = document.getElementById('gasStatusBadge');
    if (input) input.value = STATE.gasUrl;
    if (badge) {
      if (STATE.gasUrl && STATE.gasUrl.indexOf('http') === 0) {
        badge.textContent = 'Tersimpan';
        badge.className = 'rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-bold text-emerald-700';
      } else {
        badge.textContent = 'Belum Diatur';
        badge.className = 'rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-bold text-amber-800';
      }
    }
  }

  async function apiCall(action, payload, loadingMsg) {
    if (!STATE.gasUrl) {
      throw new Error('URL GAS Web App belum dikonfigurasi. Buka "Konfigurasi Endpoint GAS Web App" di halaman login.');
    }
    showLoading(loadingMsg || 'Menghubungkan ke server...');
    try {
      var response = await fetch(STATE.gasUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify(Object.assign({ action: action }, payload || {}))
      });
      var text = await response.text();
      var data;
      try {
        data = JSON.parse(text);
      } catch (parseErr) {
        throw new Error('Respons server bukan JSON valid.');
      }
      if (!response.ok || data.success === false || data.status === 'error' || data.ok === false) {
        throw new Error(data.message || data.error || 'Terjadi kesalahan pada server.');
      }
      return data.data !== undefined ? data.data : data;
    } finally {
      hideLoading();
    }
  }

  function showLoading(text) {
    var el = document.getElementById('loadingOverlay');
    var txt = document.getElementById('loadingText');
    if (txt) txt.textContent = text || 'Memproses data...';
    if (el) {
      el.classList.remove('hidden');
      el.classList.add('flex');
    }
  }

  function hideLoading() {
    var el = document.getElementById('loadingOverlay');
    if (el) {
      el.classList.add('hidden');
      el.classList.remove('flex');
    }
  }

  function showToast(message, type) {
    var container = document.getElementById('toastContainer');
    if (!container) return;
    var cls = 'bg-slate-900 text-white border-slate-700';
    if (type === 'success') cls = 'bg-emerald-700 text-white border-emerald-600';
    else if (type === 'error') cls = 'bg-red-700 text-white border-red-600';
    else if (type === 'warning') cls = 'bg-amber-600 text-white border-amber-500';

    var toast = document.createElement('div');
    toast.className = 'toast-enter rounded-2xl border px-4 py-3 text-xs font-bold shadow-xl ' + cls;
    toast.textContent = message;
    container.appendChild(toast);

    setTimeout(function () {
      toast.style.opacity = '0';
      toast.style.transition = 'opacity 0.2s ease';
      setTimeout(function () {
        if (toast.parentNode) toast.parentNode.removeChild(toast);
      }, 220);
    }, 3400);
  }

  function escapeHtml(str) {
    return String(str === null || str === undefined ? '' : str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function formatRupiah(num) {
    var val = Number(num || 0);
    if (isNaN(val)) val = 0;
    return 'Rp ' + Math.round(val).toLocaleString('id-ID');
  }

  function formatDateID(dateStr) {
    if (!dateStr) return '-';
    var parts = String(dateStr).slice(0, 10).split('-');
    if (parts.length !== 3) return String(dateStr);
    var months = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agt', 'Sep', 'Okt', 'Nov', 'Des'];
    var mIdx = parseInt(parts[1], 10) - 1;
    return parseInt(parts[2], 10) + ' ' + (months[mIdx] || parts[1]) + ' ' + parts[0];
  }

  function getAvatarUrl(foto, nama) {
    if (foto && (String(foto).indexOf('http') === 0 || String(foto).indexOf('data:image') === 0)) {
      return foto;
    }
    var n = encodeURIComponent(nama || 'TX');
    return 'https://ui-avatars.com/api/?name=' + n + '&background=C82333&color=FFFFFF&size=160&bold=true';
  }

  function formatAttendanceSource(statusRadius, lokasi) {
    var parts = [];
    if (statusRadius) parts.push(statusRadius);
    if (lokasi) parts.push(lokasi);
    return parts.length ? parts.join(' • ') : 'GPS Tercatat';
  }

  function getActiveAttendance() {
    var d = STATE.dashboard || {};
    return d.active_attendance || d.today_attendance || null;
  }

  function getDirectoryList() {
    var d = STATE.dashboard || {};
    return d.employees || d.directory || [];
  }

  function showLoginView() {
    stopCameraStream();
    stopLiveTimer();
    document.getElementById('loginView').classList.remove('hidden');
    document.getElementById('employeeView').classList.add('hidden');
    document.getElementById('adminView').classList.add('hidden');
  }

  function showEmployeeView() {
    document.getElementById('loginView').classList.add('hidden');
    document.getElementById('employeeView').classList.remove('hidden');
    document.getElementById('adminView').classList.add('hidden');
    renderEmployeeHeader();
    renderEmployeeTab(STATE.activeEmpTab);
    startLiveTimer();
    consumePendingShortcut();
  }

  function showAdminView() {
    document.getElementById('loginView').classList.add('hidden');
    document.getElementById('employeeView').classList.add('hidden');
    document.getElementById('adminView').classList.remove('hidden');
    stopLiveTimer();
    renderAdminChrome();
    renderAdminSection(STATE.activeAdminSection);
  }

  async function refreshDashboard(userId, silent) {
    var data = await apiCall('getDashboardData', { user_id: userId }, silent ? undefined : 'Memuat dashboard...');
    STATE.dashboard = data;
    if (data.user) {
      STATE.user = Object.assign({}, STATE.user, data.user);
      saveSession(STATE.user);
    }

    var isAdminViewActive = !document.getElementById('adminView').classList.contains('hidden');
    var isEmpViewActive = !document.getElementById('employeeView').classList.contains('hidden');

    if (isAdminViewActive) {
      renderAdminChrome();
      renderAdminSection(STATE.activeAdminSection);
    } else if (isEmpViewActive) {
      renderEmployeeHeader();
      renderEmployeeTab(STATE.activeEmpTab);
      startLiveTimer();
    } else {
      if (String(STATE.user.role || '').toLowerCase() === 'admin') {
        showAdminView();
      } else {
        showEmployeeView();
      }
    }
  }

  function logout() {
    saveSession(null);
    STATE.dashboard = null;
    stopCameraStream();
    stopLiveTimer();
    showLoginView();
    showToast('Anda telah keluar dari sesi.', 'info');
  }

  function bindGlobalEvents() {
    var loginForm = document.getElementById('loginForm');
    if (loginForm) {
      loginForm.addEventListener('submit', async function (e) {
        e.preventDefault();
        var uid = document.getElementById('loginUserId').value.trim();
        var pw = document.getElementById('loginPassword').value;
        try {
          var res = await apiCall('login', { user_id: uid, password: pw }, 'Memverifikasi akun...');
          var loggedUser = res.user || res;
          saveSession(loggedUser);
          await refreshDashboard(loggedUser.user_id, true);
          showToast('Selamat datang, ' + (loggedUser.nama_lengkap || loggedUser.user_id) + '!', 'success');
        } catch (err) {
          showToast(err.message, 'error');
        }
      });
    }

    var toggleGasBtn = document.getElementById('toggleGasConfigBtn');
    if (toggleGasBtn) {
      toggleGasBtn.addEventListener('click', function () {
        document.getElementById('gasConfigBox').classList.toggle('hidden');
      });
    }

    var saveGasBtn = document.getElementById('saveGasUrlBtn');
    if (saveGasBtn) {
      saveGasBtn.addEventListener('click', function () {
        var val = document.getElementById('gasUrlInput').value.trim();
        saveGasUrl(val);
        showToast('Endpoint GAS Web App disimpan.', 'success');
      });
    }

    var testGasBtn = document.getElementById('testGasUrlBtn');
    if (testGasBtn) {
      testGasBtn.addEventListener('click', async function () {
        var val = document.getElementById('gasUrlInput').value.trim();
        if (val) saveGasUrl(val);
        try {
          await apiCall('ping', {}, 'Menguji koneksi GAS...');
          showToast('Koneksi GAS Web App berhasil (Ping OK)!', 'success');
        } catch (err) {
          showToast(err.message, 'error');
        }
      });
    }

    document.querySelectorAll('[data-emp-tab]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        renderEmployeeTab(btn.getAttribute('data-emp-tab'));
      });
    });

    document.querySelectorAll('[data-emp-action]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        handleEmployeeQuickAction(btn.getAttribute('data-emp-action'));
      });
    });

    var quickClockBtn = document.getElementById('quickClockInBtn');
    if (quickClockBtn) {
      quickClockBtn.addEventListener('click', function () {
        var att = getActiveAttendance();
        var mode = att && att.jam_masuk && !att.jam_pulang ? 'pulang' : 'masuk';
        openAttendanceModal(mode);
      });
    }

    var headerMidBtn = document.getElementById('headerMidBtn');
    if (headerMidBtn) {
      headerMidBtn.addEventListener('click', function () {
        openAttendanceModal('tengah');
      });
    }

    var empRefreshBtn = document.getElementById('empRefreshBtn');
    if (empRefreshBtn) {
      empRefreshBtn.addEventListener('click', function () {
        if (STATE.user) refreshDashboard(STATE.user.user_id, false).catch(function (err) { showToast(err.message, 'error'); });
      });
    }

    var empLogoutBtn = document.getElementById('empLogoutBtn');
    if (empLogoutBtn) empLogoutBtn.addEventListener('click', logout);

    var switchToAdminBtn = document.getElementById('switchToAdminBtn');
    if (switchToAdminBtn) {
      switchToAdminBtn.addEventListener('click', function () {
        showAdminView();
      });
    }

    var switchToEmployeeBtn = document.getElementById('switchToEmployeeBtn');
    if (switchToEmployeeBtn) {
      switchToEmployeeBtn.addEventListener('click', function () {
        showEmployeeView();
      });
    }

    var adminLogoutBtn = document.getElementById('adminLogoutBtn');
    if (adminLogoutBtn) adminLogoutBtn.addEventListener('click', logout);

    var adminRefreshBtn = document.getElementById('adminRefreshBtn');
    if (adminRefreshBtn) {
      adminRefreshBtn.addEventListener('click', function () {
        if (STATE.user) refreshDashboard(STATE.user.user_id, false).catch(function (err) { showToast(err.message, 'error'); });
      });
    }

    document.querySelectorAll('.admin-nav-btn').forEach(function (btn) {
      btn.addEventListener('click', function () {
        renderAdminSection(btn.getAttribute('data-admin-section'));
        var sb = document.getElementById('adminSidebar');
        if (sb && window.innerWidth < 1024) sb.classList.add('-translate-x-full');
      });
    });

    var openSb = document.getElementById('openAdminSidebarBtn');
    var closeSb = document.getElementById('closeAdminSidebarBtn');
    if (openSb) {
      openSb.addEventListener('click', function () {
        document.getElementById('adminSidebar').classList.remove('-translate-x-full');
      });
    }
    if (closeSb) {
      closeSb.addEventListener('click', function () {
        document.getElementById('adminSidebar').classList.add('-translate-x-full');
      });
    }

    var modalCloseBtn = document.getElementById('modalCloseBtn');
    var modalBackdrop = document.getElementById('modalBackdrop');
    if (modalCloseBtn) modalCloseBtn.addEventListener('click', closeModal);
    if (modalBackdrop) {
      modalBackdrop.addEventListener('click', function (e) {
        if (e.target === modalBackdrop) closeModal();
      });
    }

    var photoInput = document.getElementById('empProfilePhotoInput');
    if (photoInput) {
      photoInput.addEventListener('change', function (e) {
        var file = e.target.files && e.target.files[0];
        if (!file) return;
        compressImageFile(file, 480, 0.8, async function (dataUrl) {
          try {
            await apiCall('updateProfilePhoto', {
              user_id: STATE.user.user_id,
              foto_base64: dataUrl
            }, 'Mengunggah foto profil...');
            showToast('Foto profil berhasil diperbarui!', 'success');
            await refreshDashboard(STATE.user.user_id, true);
          } catch (err) {
            showToast(err.message, 'error');
          }
        });
      });
    }

    var chgPwBtn = document.getElementById('empChangePasswordBtn');
    if (chgPwBtn) {
      chgPwBtn.addEventListener('click', openChangePasswordModal);
    }

    window.addEventListener('beforeinstallprompt', function (e) {
      e.preventDefault();
      STATE.deferredInstallPrompt = e;
      ['loginInstallBtn', 'empInstallPwaBtn'].forEach(function (id) {
        var el = document.getElementById(id);
        if (el) {
          el.classList.remove('hidden');
          el.classList.add('flex');
        }
      });
    });

    ['loginInstallBtn', 'empInstallPwaBtn'].forEach(function (id) {
      var el = document.getElementById(id);
      if (el) {
        el.addEventListener('click', async function () {
          if (!STATE.deferredInstallPrompt) return;
          STATE.deferredInstallPrompt.prompt();
          await STATE.deferredInstallPrompt.userChoice;
          STATE.deferredInstallPrompt = null;
          el.classList.add('hidden');
          el.classList.remove('flex');
        });
      }
    });
  }

  function registerServiceWorker() {
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.register('./service-worker.js').catch(function () {});
    }
  }

  function openModal(title, bodyHtml, wide) {
    var card = document.getElementById('modalCard');
    if (card) {
      card.className = wide
        ? 'max-h-[92vh] w-full max-w-2xl overflow-y-auto rounded-t-3xl bg-white shadow-2xl sm:rounded-3xl'
        : 'max-h-[92vh] w-full max-w-lg overflow-y-auto rounded-t-3xl bg-white shadow-2xl sm:rounded-3xl';
    }
    document.getElementById('modalTitle').textContent = title || 'Detail';
    document.getElementById('modalBody').innerHTML = bodyHtml || '';
    var backdrop = document.getElementById('modalBackdrop');
    backdrop.classList.remove('hidden');
    backdrop.classList.add('flex');
  }

  function closeModal() {
    stopCameraStream();
    if (STATE.empMap) {
      STATE.empMap.remove();
      STATE.empMap = null;
    }
    var backdrop = document.getElementById('modalBackdrop');
    backdrop.classList.add('hidden');
    backdrop.classList.remove('flex');
  }

  function openImageModal(title, url) {
    openModal(title || 'Foto Bukti', '<div class="flex justify-center"><img src="' + escapeHtml(url) + '" alt="Bukti" class="max-h-[70vh] rounded-2xl object-contain" /></div>');
  }

  function renderEmployeeHeader() {
    var u = STATE.user || {};
    var d = STATE.dashboard || {};
    var off = d.office || {};

    document.getElementById('empCompanyName').textContent = off.nama_perusahaan || 'PT TalentaX Nusantara';
    var tglStr = (d.today && d.today.tanggal_label) || formatDateID((d.today && d.today.tanggal) || new Date().toISOString().slice(0, 10));
    var hariStatus = (d.today && d.today.status_hari) ? ' • ' + d.today.status_hari : '';
    document.getElementById('empTodayDate').textContent = tglStr + hariStatus;

    document.getElementById('empAvatar').src = getAvatarUrl(u.foto_profil, u.nama_lengkap);
    document.getElementById('empName').textContent = u.nama_lengkap || u.user_id || 'Karyawan';
    document.getElementById('empRoleMeta').textContent = (u.divisi || '-') + ' • ' + (u.jabatan || '-');
    document.getElementById('empScheduleBadge').textContent = u.kategori_jadwal || 'Office';
    document.getElementById('empTenureBadge').textContent = u.masa_kerja_realtime || 'Masa Kerja';

    var adminBtn = document.getElementById('switchToAdminBtn');
    if (adminBtn) {
      if (String(u.role || '').toLowerCase() === 'admin') adminBtn.classList.remove('hidden');
      else adminBtn.classList.add('hidden');
    }

    document.getElementById('empSisaCutiCard').innerHTML = escapeHtml(u.sisa_cuti_tahunan || 0) + ' <span class="text-xs font-medium text-slate-500">hr</span>';
    document.getElementById('empIstirahatPanjangCard').innerHTML = escapeHtml(u.hak_istirahat_panjang || 0) + ' <span class="text-xs font-medium text-slate-500">hr</span>';

    var isOffice = String(u.kategori_jadwal || '').toLowerCase() === 'office';
    var thirdLbl = document.getElementById('empThirdStatLabel');
    var thirdVal = document.getElementById('empThirdStatValue');
    if (isOffice) {
      thirdLbl.textContent = 'Saldo OT Office';
      thirdVal.innerHTML = escapeHtml(u.saldo_menit_overtime_office || 0) + ' <span class="text-xs font-medium text-slate-500">mnt</span>';
    } else {
      var ots = d.my_overtimes || [];
      var curMonth = ((d.today && d.today.tanggal) || new Date().toISOString().slice(0, 10)).slice(0, 7);
      var sumHours = 0;
      ots.forEach(function (o) {
        if (String(o.tanggal || '').indexOf(curMonth) === 0 && o.status_approval !== 'Rejected') {
          sumHours += Number(o.total_jam_lembur || 0);
        }
      });
      thirdLbl.textContent = 'Lembur Bln';
      thirdVal.innerHTML = escapeHtml(Math.round(sumHours * 100) / 100) + ' <span class="text-xs font-medium text-slate-500">jam</span>';
    }

    var att = getActiveAttendance();
    var quickTitle = document.getElementById('quickClockTitle');
    var quickSub = document.getElementById('quickClockSub');
    if (att && att.jam_masuk && !att.jam_pulang) {
      quickTitle.textContent = 'Absen Pulang';
      quickSub.textContent = 'Masuk ' + att.jam_masuk;
    } else if (att && att.jam_pulang) {
      quickTitle.textContent = 'Selesai Kerja';
      quickSub.textContent = 'Pulang ' + att.jam_pulang;
    } else {
      quickTitle.textContent = 'Absen Masuk';
      quickSub.textContent = 'Selfie & GPS Wajib';
    }

    var midWrap = document.getElementById('midAttendanceIndicatorWrap');
    var spec = d.shift_spec || {};
    var isChfRequired = String(u.kategori_jadwal) === 'CHF dan Pengapalan' || Boolean(spec.midRequired);
    if (midWrap) {
      if (isChfRequired && att && att.jam_masuk && !att.jam_absen_tengah && !att.jam_pulang) {
        midWrap.classList.remove('hidden');
        var winLbl = (spec.midStartTime && spec.midEndTime)
          ? (spec.shift + ' (' + spec.midStartTime + '-' + spec.midEndTime + ')')
          : 'CHF Wajib';
        document.getElementById('headerMidWindowText').textContent = winLbl;
      } else {
        midWrap.classList.add('hidden');
      }
    }

    var badge = document.getElementById('empInboxBadge');
    if (badge) {
      var pendLeaves = (d.my_leaves || []).filter(function (x) { return x.status_approval === 'Pending'; }).length;
      var pendOt = (d.my_overtimes || []).filter(function (x) { return x.status_approval === 'Pending'; }).length;
      var totPend = d.inbox_badge !== undefined ? Number(d.inbox_badge) : (pendLeaves + pendOt);
      if (totPend > 0) {
        badge.textContent = totPend;
        badge.classList.remove('hidden');
      } else {
        badge.classList.add('hidden');
      }
    }
  }

  function startLiveTimer() {
    stopLiveTimer();
    updateLiveTimerDisplay();
    STATE.timerInterval = setInterval(updateLiveTimerDisplay, 1000);
  }

  function stopLiveTimer() {
    if (STATE.timerInterval) {
      clearInterval(STATE.timerInterval);
      STATE.timerInterval = null;
    }
  }

  function updateLiveTimerDisplay() {
    var disp = document.getElementById('liveTimerDisplay');
    var sub = document.getElementById('liveTimerSub');
    if (!disp || !sub) return;

    var d = STATE.dashboard || {};
    var att = getActiveAttendance();
    var today = (d.today && d.today.tanggal) || new Date().toISOString().slice(0, 10);

    if (!att || !att.jam_masuk) {
      disp.textContent = '00:00:00';
      sub.textContent = 'Belum Absen Masuk';
      return;
    }

    var startDate = parseDateTimeSafe(att.tanggal || today, att.jam_masuk);
    if (!startDate) {
      disp.textContent = '00:00:00';
      sub.textContent = 'Jam masuk: ' + att.jam_masuk;
      return;
    }

    var endDate = att.jam_pulang ? parseDateTimeSafe(att.tanggal || today, att.jam_pulang) : new Date();
    if (endDate < startDate) endDate = new Date(endDate.getTime() + 86400000);

    var diffSec = Math.max(0, Math.floor((endDate.getTime() - startDate.getTime()) / 1000));
    var hh = String(Math.floor(diffSec / 3600)).padStart(2, '0');
    var mm = String(Math.floor((diffSec % 3600) / 60)).padStart(2, '0');
    var ss = String(diffSec % 60).padStart(2, '0');
    disp.textContent = hh + ':' + mm + ':' + ss;
    sub.textContent = att.jam_pulang
      ? 'Selesai (' + att.jam_masuk + ' - ' + att.jam_pulang + ')'
      : 'Sedang bekerja (' + (att.shift || 'Reguler') + ') sejak ' + att.jam_masuk;
  }

  function parseDateTimeSafe(dateStr, timeStr) {
    var dParts = String(dateStr || '').slice(0, 10).split('-').map(Number);
    var tParts = String(timeStr || '').split(':').map(Number);
    if (dParts.length !== 3 || tParts.length < 2) return null;
    return new Date(dParts[0], dParts[1] - 1, dParts[2], tParts[0] || 0, tParts[1] || 0, tParts[2] || 0);
  }

  function renderEmployeeTab(tabName) {
    STATE.activeEmpTab = tabName;
    document.querySelectorAll('.emp-nav-btn').forEach(function (btn) {
      btn.classList.toggle('active', btn.getAttribute('data-emp-tab') === tabName);
    });
    document.querySelectorAll('.emp-tab-panel').forEach(function (panel) {
      panel.classList.add('hidden');
    });

    if (tabName === 'Home') {
      document.getElementById('empTabHome').classList.remove('hidden');
      renderAnnouncements();
    } else if (tabName === 'Employee') {
      document.getElementById('empTabEmployee').classList.remove('hidden');
      renderEmployeeDirectory();
    } else if (tabName === 'Inbox') {
      document.getElementById('empTabInbox').classList.remove('hidden');
      renderEmployeeInbox();
    } else if (tabName === 'Account') {
      document.getElementById('empTabAccount').classList.remove('hidden');
      renderEmployeeAccount();
    }
  }

  function renderAnnouncements() {
    var list = (STATE.dashboard && STATE.dashboard.announcements) || [];
    var container = document.getElementById('empAnnouncementList');
    var countEl = document.getElementById('empAnnouncementCount');
    if (countEl) countEl.textContent = list.length + ' Info';
    if (!container) return;

    if (!list.length) {
      container.innerHTML = '<div class="rounded-2xl bg-white p-4 text-center text-xs text-slate-400 shadow-xs">Belum ada pengumuman terbaru.</div>';
      return;
    }

    container.innerHTML = list.map(function (a) {
      return (
        '<div class="rounded-2xl bg-white p-4 shadow-xs space-y-1">' +
          '<div class="flex items-center justify-between gap-2">' +
            '<h4 class="text-xs font-extrabold text-slate-800">' + escapeHtml(a.judul) + '</h4>' +
            '<span class="text-[10px] font-semibold text-slate-400">' + escapeHtml(formatDateID(a.tanggal || '')) + '</span>' +
          '</div>' +
          '<p class="text-xs text-slate-600 leading-relaxed">' + escapeHtml(a.isi) + '</p>' +
        '</div>'
      );
    }).join('');
  }

  function renderEmployeeDirectory() {
    var users = getDirectoryList();
    var listEl = document.getElementById('empDirectoryList');
    var searchEl = document.getElementById('empDirectorySearch');
    if (!listEl) return;

    function draw() {
      var q = (searchEl && searchEl.value || '').toLowerCase().trim();
      var filtered = users.filter(function (u) {
        return !q ||
          String(u.nama_lengkap || '').toLowerCase().indexOf(q) !== -1 ||
          String(u.divisi || '').toLowerCase().indexOf(q) !== -1 ||
          String(u.jabatan || '').toLowerCase().indexOf(q) !== -1;
      });

      if (!filtered.length) {
        listEl.innerHTML = '<div class="rounded-2xl bg-white p-4 text-center text-xs text-slate-400">Tidak ada rekan kerja ditemukan.</div>';
        return;
      }

      listEl.innerHTML = filtered.map(function (u) {
        var hadirBadge = u.status_hadir_hari_ini
          ? '<span class="rounded-full bg-emerald-50 text-emerald-700 px-2 py-0.5 text-[10px] font-bold">' + escapeHtml(u.status_hadir_hari_ini) + '</span>'
          : '';
        return (
          '<div class="flex items-center gap-3 rounded-2xl bg-white p-3.5 shadow-xs">' +
            '<img src="' + escapeHtml(getAvatarUrl(u.foto_profil, u.nama_lengkap)) + '" class="h-11 w-11 rounded-xl object-cover bg-slate-100 shrink-0" />' +
            '<div class="min-w-0 flex-1">' +
              '<p class="text-xs font-extrabold text-slate-800 truncate">' + escapeHtml(u.nama_lengkap) + '</p>' +
              '<p class="text-[11px] text-slate-500 truncate">' + escapeHtml(u.jabatan || '-') + ' • ' + escapeHtml(u.divisi || '-') + '</p>' +
              (hadirBadge ? '<div class="mt-1">' + hadirBadge + '</div>' : '') +
            '</div>' +
            '<span class="rounded-full bg-slate-100 px-2.5 py-1 text-[10px] font-bold text-slate-600 shrink-0">' + escapeHtml(u.kategori_jadwal || 'Office') + '</span>' +
          '</div>'
        );
      }).join('');
    }

    if (searchEl && !searchEl.dataset.bound) {
      searchEl.dataset.bound = '1';
      searchEl.addEventListener('input', draw);
    }
    draw();
  }

  function renderEmployeeInbox() {
    var d = STATE.dashboard || {};
    var leaves = d.my_leaves || [];
    var overtimes = d.my_overtimes || [];
    var container = document.getElementById('empInboxList');
    if (!container) return;

    var items = [];
    leaves.forEach(function (l) {
      items.push({
        sortKey: String(l.tanggal_mulai || l.pengajuan_id || ''),
        html:
          '<div class="rounded-2xl bg-white p-3.5 shadow-xs text-xs space-y-1">' +
            '<div class="flex items-center justify-between gap-2">' +
              '<span class="font-extrabold text-slate-800">' + escapeHtml(l.jenis_pengajuan) + ' (' + escapeHtml(l.jumlah_hari_kerja) + ' hr)</span>' +
              '<span class="badge-pill ' + statusBadgeClass(l.status_approval) + '">' + escapeHtml(l.status_approval) + '</span>' +
            '</div>' +
            '<p class="text-slate-600">' + escapeHtml(formatDateID(l.tanggal_mulai)) + ' s.d. ' + escapeHtml(formatDateID(l.tanggal_selesai)) + (l.kategori_cuti_uu ? ' • ' + escapeHtml(l.kategori_cuti_uu) : '') + '</p>' +
            '<p class="text-slate-500">' + escapeHtml(l.keterangan || '-') + '</p>' +
          '</div>'
      });
    });

    overtimes.forEach(function (o) {
      items.push({
        sortKey: String(o.tanggal || o.lembur_id || ''),
        html:
          '<div class="rounded-2xl bg-white p-3.5 shadow-xs text-xs space-y-1">' +
            '<div class="flex items-center justify-between gap-2">' +
              '<span class="font-extrabold text-slate-800">Lembur ' + escapeHtml(o.total_jam_lembur) + ' Jam (' + escapeHtml(o.kategori_jadwal) + ')</span>' +
              '<span class="badge-pill ' + statusBadgeClass(o.status_approval) + '">' + escapeHtml(o.status_approval) + '</span>' +
            '</div>' +
            '<p class="text-slate-600">' + escapeHtml(formatDateID(o.tanggal)) + ' • ' + escapeHtml(o.jam_mulai) + ' - ' + escapeHtml(o.jam_selesai) + '</p>' +
            '<p class="text-slate-500">Perintah: ' + escapeHtml(o.perintah_lembur || '-') + '</p>' +
          '</div>'
      });
    });

    items.sort(function (a, b) { return b.sortKey.localeCompare(a.sortKey); });

    if (!items.length) {
      container.innerHTML = '<div class="rounded-2xl bg-white p-4 text-center text-xs text-slate-400">Belum ada riwayat pengajuan.</div>';
    } else {
      container.innerHTML = items.map(function (x) { return x.html; }).join('');
    }
  }

  function statusBadgeClass(st) {
    if (st === 'Approved') return 'badge-approved';
    if (st === 'Rejected') return 'badge-rejected';
    return 'badge-pending';
  }

  function renderEmployeeAccount() {
    var u = STATE.user || {};
    var el = document.getElementById('empAccountDetails');
    if (!el) return;
    var rows = [
      ['User ID', u.user_id],
      ['Nama Lengkap', u.nama_lengkap],
      ['Divisi', u.divisi],
      ['Jabatan', u.jabatan],
      ['Kategori Jadwal', u.kategori_jadwal],
      ['Tanggal Mulai Kerja', formatDateID(u.tanggal_mulai_kerja)],
      ['Masa Kerja', u.masa_kerja_realtime || '-'],
      ['Sisa Cuti Tahunan', (u.sisa_cuti_tahunan || 0) + ' hari'],
      ['Hak Istirahat Panjang', (u.hak_istirahat_panjang || 0) + ' hari'],
      ['Saldo OT Office', (u.saldo_menit_overtime_office || 0) + ' menit']
    ];
    el.innerHTML = rows.map(function (r) {
      return (
        '<div class="flex items-center justify-between py-1.5 border-b border-slate-100 last:border-0">' +
          '<span class="text-slate-500">' + escapeHtml(r[0]) + '</span>' +
          '<span class="font-bold text-slate-800">' + escapeHtml(r[1] || '-') + '</span>' +
        '</div>'
      );
    }).join('');
  }

  function handleEmployeeQuickAction(action) {
    var att = getActiveAttendance();
    if (action === 'openAttendanceModal') {
      openAttendanceModal(att && att.jam_masuk && !att.jam_pulang ? 'pulang' : 'masuk');
    } else if (action === 'openTimeOffModal') {
      openTimeOffModal();
    } else if (action === 'openOvertimeModal') {
      openOvertimeModal();
    } else if (action === 'openSubPageHistory') {
      openAttendanceHistoryModal();
    } else if (action === 'openSubPagePayslip') {
      openEmployeePayslipModal();
    } else if (action === 'switchTabEmployee') {
      renderEmployeeTab('Employee');
    } else if (action === 'scrollToAnnouncement') {
      renderEmployeeTab('Home');
      var sec = document.getElementById('empAnnouncementSection');
      if (sec) sec.scrollIntoView({ behavior: 'smooth' });
    } else if (action === 'openHolidayCalendarModal') {
      openHolidayCalendarModal();
    }
  }

  function openHolidayCalendarModal() {
    var hols = (STATE.dashboard && STATE.dashboard.holidays) || [];
    var html = !hols.length
      ? '<p class="text-xs text-slate-400 text-center py-4">Belum ada data hari libur nasional / cuti bersama.</p>'
      : '<div class="space-y-2">' + hols.map(function (h) {
          return (
            '<div class="flex items-center justify-between rounded-xl bg-slate-50 px-3.5 py-2.5 text-xs border border-slate-100">' +
              '<div><p class="font-extrabold text-slate-800">' + escapeHtml(h.keterangan_libur) + '</p><p class="text-[11px] text-slate-500">' + escapeHtml(formatDateID(h.tanggal)) + '</p></div>' +
              '<span class="rounded-full bg-red-50 text-brand px-2.5 py-1 text-[10px] font-bold">' + escapeHtml(h.jenis_libur || 'Libur') + '</span>' +
            '</div>'
          );
        }).join('') + '</div>';
    openModal('Kalender Libur & Cuti Bersama', html);
  }

  function openAttendanceHistoryModal() {
    var rows = (STATE.dashboard && STATE.dashboard.my_attendance) || [];
    var html = !rows.length
      ? '<p class="text-xs text-slate-400 text-center py-4">Belum ada riwayat absensi.</p>'
      : '<div class="space-y-2.5">' + rows.map(function (r) {
          var denda = Number(r.denda_telat || 0) + Number(r.denda_tidak_absen_masuk || 0) + Number(r.denda_tidak_absen_pulang || 0);
          return (
            '<div class="rounded-2xl border border-slate-100 bg-slate-50/70 p-3 text-xs space-y-1">' +
              '<div class="flex items-center justify-between">' +
                '<span class="font-extrabold text-slate-800">' + escapeHtml(formatDateID(r.tanggal)) + ' (' + escapeHtml(r.shift || '-') + ')</span>' +
                '<span class="text-[11px] font-bold text-slate-500">' + escapeHtml(r.status_hari || 'Kerja') + '</span>' +
              '</div>' +
              '<p class="text-slate-600">Masuk: <strong>' + escapeHtml(r.jam_masuk || '-') + '</strong> • Tengah: <strong>' + escapeHtml(r.jam_absen_tengah || '-') + '</strong> • Pulang: <strong>' + escapeHtml(r.jam_pulang || '-') + '</strong></p>' +
              (denda > 0 ? '<p class="font-bold text-red-600">Denda: ' + formatRupiah(denda) + '</p>' : '') +
              (Number(r.potong_cuti_absen_tengah || 0) > 0 ? '<p class="font-bold text-amber-700">Potong Cuti Tengah: -' + r.potong_cuti_absen_tengah + ' hari</p>' : '') +
            '</div>'
          );
        }).join('') + '</div>';
    openModal('Riwayat Kehadiran Saya', html);
  }

  function openEmployeePayslipModal() {
    var payslips = (STATE.dashboard && STATE.dashboard.my_payrolls) || [];
    var office = STATE.dashboard && STATE.dashboard.office;
    var html = !payslips.length
      ? '<p class="text-xs text-slate-400 text-center py-4">Belum ada slip gaji yang diterbitkan untuk akun Anda.</p>'
      : '<div class="space-y-2.5">' + payslips.map(function (p, i) {
          return (
            '<div class="flex items-center justify-between gap-3 rounded-2xl border border-slate-100 bg-slate-50 p-3.5 text-xs">' +
              '<div><p class="font-extrabold text-slate-800">Periode ' + escapeHtml(p.periode) + '</p><p class="text-sm font-extrabold text-emerald-700 mt-0.5">' + formatRupiah(p.total_gaji_bersih) + '</p></div>' +
              '<button type="button" data-emp-dl-slip="' + i + '" class="rounded-xl bg-slate-900 hover:bg-slate-700 text-white font-bold px-3.5 py-2 transition cursor-pointer">PDF</button>' +
            '</div>'
          );
        }).join('') + '</div>';

    openModal('Slip Gaji Saya', html);
    document.querySelectorAll('[data-emp-dl-slip]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        exportPayslipPDF(payslips[Number(btn.getAttribute('data-emp-dl-slip'))], office);
      });
    });
  }

  function openChangePasswordModal() {
    var html =
      '<form id="changePwForm" class="space-y-3">' +
        '<div><label class="mb-1 block text-xs font-bold text-slate-600">Password Lama</label>' +
        '<input id="oldPwInput" type="password" required class="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm" /></div>' +
        '<div><label class="mb-1 block text-xs font-bold text-slate-600">Password Baru</label>' +
        '<input id="newPwInput" type="password" required minlength="4" class="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm" /></div>' +
        '<button type="submit" class="w-full rounded-xl bg-brand hover:bg-brand-dark text-white font-extrabold text-xs py-3 transition cursor-pointer">Simpan Password Baru</button>' +
      '</form>';

    openModal('Ganti Password', html);
    document.getElementById('changePwForm').addEventListener('submit', async function (e) {
      e.preventDefault();
      try {
        var res = await apiCall('changePassword', {
          user_id: STATE.user.user_id,
          old_password: document.getElementById('oldPwInput').value,
          new_password: document.getElementById('newPwInput').value
        }, 'Memperbarui password...');
        closeModal();
        showToast(res.message || 'Password berhasil diperbarui.', 'success');
      } catch (err) {
        showToast(err.message, 'error');
      }
    });
  }

  function openAttendanceModal(mode) {
    STATE.capturedPhotoBase64 = '';
    STATE.currentGeo = null;

    var cat = String((STATE.user && STATE.user.kategori_jadwal) || '');
    var isShift = (cat === 'CHF dan Pengapalan' || cat === 'Pengawasan Simpang KTA');
    var activeAtt = getActiveAttendance();
    var defaultShift = (activeAtt && activeAtt.shift) || 'Shift I';

    var titleMap = {
      masuk: 'Absen Masuk (Selfie & GPS)',
      tengah: 'Absen Tengah Shift (Selfie)',
      pulang: 'Absen Pulang (Selfie & GPS)'
    };

    var reasonFieldId = mode === 'masuk' ? 'attReasonMasuk' : (mode === 'pulang' ? 'attReasonPulang' : '');

    var html =
      '<form id="attendanceSubmitForm" class="space-y-3.5">' +
        (isShift && mode === 'masuk'
          ? '<div><label class="mb-1 block text-xs font-bold text-slate-600">Shift Kerja</label>' +
            '<select id="attShiftSelect" class="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-bold">' +
              SHIFT_LIST.map(function (s) {
                return '<option value="' + escapeHtml(s) + '" ' + (defaultShift === s ? 'selected' : '') + '>' + escapeHtml(s) + '</option>';
              }).join('') +
            '</select></div>'
          : '') +

        '<div class="relative rounded-2xl overflow-hidden bg-slate-900 aspect-[4/3] flex items-center justify-center">' +
          '<video id="attVideo" autoplay playsinline muted class="w-full h-full object-cover"></video>' +
          '<img id="attPhotoPreview" alt="Hasil Selfie" class="hidden w-full h-full object-cover" />' +
          '<canvas id="attCanvas" class="hidden"></canvas>' +
        '</div>' +

        '<div class="flex items-center gap-2">' +
          '<button type="button" id="attSnapBtn" class="flex-1 rounded-xl bg-slate-900 hover:bg-slate-800 text-white font-bold text-xs py-2.5 transition cursor-pointer">Ambil Foto Selfie</button>' +
          '<button type="button" id="attRetakeBtn" class="hidden flex-1 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 font-bold text-xs py-2.5 transition cursor-pointer">Ulangi Foto</button>' +
        '</div>' +

        '<div id="attGeoStatus" class="rounded-xl bg-slate-50 border border-slate-200 px-3 py-2 text-xs text-slate-600 font-semibold">Mendeteksi lokasi GPS...</div>' +
        '<div id="attGeofenceMap" class="h-36 w-full rounded-2xl border border-slate-200"></div>' +

        (reasonFieldId
          ? '<div id="attReasonWrap" class="hidden">' +
              '<label class="mb-1 block text-xs font-bold text-amber-800">Alasan di Luar Radius Kantor (Wajib jika di luar radius)</label>' +
              '<input id="' + reasonFieldId + '" type="text" placeholder="Contoh: Tugas lapangan / pengecekan stockpile / perjalanan dinas" class="w-full rounded-xl border border-amber-300 bg-amber-50/60 px-3 py-2 text-xs focus:border-brand focus:bg-white focus:outline-none" />' +
            '</div>'
          : '') +

        '<button type="submit" class="w-full rounded-xl bg-brand hover:bg-brand-dark text-white font-extrabold text-sm py-3 shadow-lg shadow-brand/25 transition cursor-pointer">Kirim Absensi</button>' +
      '</form>';

    openModal(titleMap[mode] || 'Absensi', html);
    startCameraStream();
    detectGeolocation();

    document.getElementById('attSnapBtn').addEventListener('click', snapCameraPhoto);
    document.getElementById('attRetakeBtn').addEventListener('click', function () {
      STATE.capturedPhotoBase64 = '';
      document.getElementById('attPhotoPreview').classList.add('hidden');
      document.getElementById('attVideo').classList.remove('hidden');
      document.getElementById('attSnapBtn').classList.remove('hidden');
      document.getElementById('attRetakeBtn').classList.add('hidden');
    });

    document.getElementById('attendanceSubmitForm').addEventListener('submit', async function (e) {
      e.preventDefault();
      if (!STATE.capturedPhotoBase64) {
        showToast('Ambil foto selfie terlebih dahulu.', 'warning');
        return;
      }

      var actionName = mode === 'tengah' ? 'midAttendance' : (mode === 'pulang' ? 'clockOut' : 'clockIn');
      var payload = {
        user_id: STATE.user.user_id,
        foto_base64: STATE.capturedPhotoBase64
      };

      if (activeAtt && activeAtt.absen_id && mode !== 'masuk') {
        payload.absen_id = activeAtt.absen_id;
      }

      if (mode === 'masuk') {
        if (!STATE.currentGeo) {
          showToast('Lokasi GPS belum tersedia. Izinkan akses lokasi.', 'warning');
          return;
        }
        var shiftEl = document.getElementById('attShiftSelect');
        payload.shift = shiftEl ? shiftEl.value : (cat === 'Office' ? 'Office' : 'Shift I');
        payload.latitude = STATE.currentGeo.latitude;
        payload.longitude = STATE.currentGeo.longitude;
        var reasonM = document.getElementById('attReasonMasuk');
        if (reasonM && reasonM.value.trim()) payload.alasan_masuk = reasonM.value.trim();
      } else if (mode === 'pulang') {
        if (!STATE.currentGeo) {
          showToast('Lokasi GPS belum tersedia. Izinkan akses lokasi.', 'warning');
          return;
        }
        payload.latitude = STATE.currentGeo.latitude;
        payload.longitude = STATE.currentGeo.longitude;
        var reasonP = document.getElementById('attReasonPulang');
        if (reasonP && reasonP.value.trim()) payload.alasan_pulang = reasonP.value.trim();
      }

      try {
        var res = await apiCall(actionName, payload, 'Mengirim absensi...');
        closeModal();
        showToast(res.message || 'Absensi berhasil dicatat!', 'success');
        await refreshDashboard(STATE.user.user_id, true);
      } catch (err) {
        showToast(err.message, 'error');
      }
    });
  }

  function startCameraStream() {
    stopCameraStream();
    var video = document.getElementById('attVideo');
    if (!video || !navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) return;

    navigator.mediaDevices.getUserMedia({ video: { facingMode: 'user' }, audio: false })
      .then(function (stream) {
        STATE.cameraStream = stream;
        if (video) {
          video.srcObject = stream;
          video.play().catch(function () {});
        }
      })
      .catch(function () {
        showToast('Kamera tidak dapat diakses. Periksa izin kamera browser.', 'warning');
      });
  }

  function stopCameraStream() {
    if (STATE.cameraStream) {
      STATE.cameraStream.getTracks().forEach(function (t) { t.stop(); });
      STATE.cameraStream = null;
    }
  }

  function snapCameraPhoto() {
    var video = document.getElementById('attVideo');
    var canvas = document.getElementById('attCanvas');
    var preview = document.getElementById('attPhotoPreview');
    if (!video || !canvas || !preview || !video.videoWidth) {
      showToast('Kamera belum siap.', 'warning');
      return;
    }

    var targetW = 640;
    var ratio = video.videoHeight / video.videoWidth;
    canvas.width = targetW;
    canvas.height = Math.round(targetW * ratio);
    var ctx = canvas.getContext('2d');
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);

    var dataUrl = canvas.toDataURL('image/jpeg', 0.78);
    STATE.capturedPhotoBase64 = dataUrl;
    preview.src = dataUrl;
    preview.classList.remove('hidden');
    video.classList.add('hidden');
    document.getElementById('attSnapBtn').classList.add('hidden');
    document.getElementById('attRetakeBtn').classList.remove('hidden');
  }

  function compressImageFile(file, maxWidth, quality, callback) {
    var reader = new FileReader();
    reader.onload = function (ev) {
      var img = new Image();
      img.onload = function () {
        var w = img.width;
        var h = img.height;
        if (w > maxWidth) {
          h = Math.round((h * maxWidth) / w);
          w = maxWidth;
        }
        var c = document.createElement('canvas');
        c.width = w;
        c.height = h;
        c.getContext('2d').drawImage(img, 0, 0, w, h);
        callback(c.toDataURL('image/jpeg', quality));
      };
      img.src = ev.target.result;
    };
    reader.readAsDataURL(file);
  }

  function detectGeolocation() {
    var statusEl = document.getElementById('attGeoStatus');
    var reasonWrap = document.getElementById('attReasonWrap');
    var off = (STATE.dashboard && STATE.dashboard.office) || {};
    var offLat = Number(off.latitude || -2.2099);
    var offLng = Number(off.longitude || 113.9191);
    var offRad = Number(off.radius_meter || 150);

    renderAttendanceMiniMap(offLat, offLng, offRad, null);

    if (!navigator.geolocation) {
      if (statusEl) statusEl.textContent = 'Browser tidak mendukung Geolocation.';
      return;
    }

    navigator.geolocation.getCurrentPosition(
      function (pos) {
        var lat = pos.coords.latitude;
        var lng = pos.coords.longitude;
        var acc = Math.round(pos.coords.accuracy || 0);
        STATE.currentGeo = { latitude: lat, longitude: lng, accuracy: acc };

        var dist = Math.round(haversineMeters(lat, lng, offLat, offLng));
        var inside = dist <= offRad;
        if (statusEl) {
          statusEl.innerHTML =
            '<span class="' + (inside ? 'text-emerald-700' : 'text-amber-700') + '">' +
            (inside ? 'Dalam Radius Kantor' : 'Di Luar Radius Kantor') +
            ' (' + dist + ' m / batas ' + offRad + ' m • Akurasi ±' + acc + ' m)</span>';
        }
        if (reasonWrap) {
          if (!inside) reasonWrap.classList.remove('hidden');
          else reasonWrap.classList.add('hidden');
        }
        renderAttendanceMiniMap(offLat, offLng, offRad, [lat, lng]);
      },
      function (err) {
        if (statusEl) statusEl.textContent = 'Gagal mengambil GPS: ' + (err.message || 'Izin ditolak');
      },
      { enableHighAccuracy: true, timeout: 12000, maximumAge: 0 }
    );
  }

  function haversineMeters(lat1, lon1, lat2, lon2) {
    var R = 6371000;
    var toRad = function (d) { return (d * Math.PI) / 180; };
    var dLat = toRad(lat2 - lat1);
    var dLon = toRad(lon2 - lon1);
    var a =
      Math.sin(dLat / 2) * Math.sin(dLat / 2) +
      Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
    return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  }

  function renderAttendanceMiniMap(offLat, offLng, offRad, userLatLng) {
    var mapContainer = document.getElementById('attGeofenceMap');
    if (!mapContainer || typeof L === 'undefined') return;
    if (STATE.empMap) {
      STATE.empMap.remove();
      STATE.empMap = null;
    }
    var center = userLatLng || [offLat, offLng];
    STATE.empMap = L.map('attGeofenceMap').setView(center, 15);
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', { attribution: '&copy; OpenStreetMap' }).addTo(STATE.empMap);
    L.circle([offLat, offLng], { radius: offRad, color: '#C82333', fillColor: '#C82333', fillOpacity: 0.14 }).addTo(STATE.empMap);
    if (userLatLng) {
      L.marker(userLatLng).addTo(STATE.empMap).bindPopup('Posisi Anda').openPopup();
    }
  }

  // Selaras dengan validTypes di handleSubmitLeave_ pada Code.gs:
  // ['Cuti Tahunan', 'Istirahat Panjang', 'Cuti Khusus UU 27/2026', 'Izin Tidak Masuk', 'Izin Sakit']
  function openTimeOffModal() {
    var today = (STATE.dashboard && STATE.dashboard.today && STATE.dashboard.today.tanggal) || new Date().toISOString().slice(0, 10);
    var html =
      '<form id="timeOffForm" class="space-y-3.5">' +
        '<div><label class="mb-1 block text-xs font-bold text-slate-600">Jenis Pengajuan</label>' +
        '<select id="toJenis" class="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-bold">' +
          '<option value="Cuti Tahunan">Cuti Tahunan</option>' +
          '<option value="Istirahat Panjang">Istirahat Panjang</option>' +
          '<option value="Cuti Khusus UU 27/2026">Cuti Khusus UU 27/2026</option>' +
          '<option value="Izin Tidak Masuk">Izin Tidak Masuk (Potong Cuti)</option>' +
          '<option value="Izin Sakit">Izin Sakit</option>' +
        '</select></div>' +

        '<div id="toKategoriUuWrap" class="hidden">' +
          '<label class="mb-1 block text-xs font-bold text-slate-600">Kategori Cuti Khusus UU 27/2026</label>' +
          '<select id="toKategoriUu" class="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-semibold">' +
            CUTI_UU_LIST.map(function (c) { return '<option value="' + escapeHtml(c) + '">' + escapeHtml(c) + '</option>'; }).join('') +
          '</select>' +
        '</div>' +

        '<div class="grid grid-cols-2 gap-3">' +
          '<div><label class="mb-1 block text-xs font-bold text-slate-600">Tanggal Mulai</label>' +
          '<input id="toStart" type="date" value="' + today + '" required class="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm" /></div>' +
          '<div><label class="mb-1 block text-xs font-bold text-slate-600">Tanggal Selesai</label>' +
          '<input id="toEnd" type="date" value="' + today + '" required class="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm" /></div>' +
        '</div>' +

        '<div><label class="mb-1 block text-xs font-bold text-slate-600">Keterangan / Alasan</label>' +
        '<textarea id="toKet" rows="2" required placeholder="Tuliskan alasan pengajuan..." class="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs"></textarea></div>' +

        '<div><label class="mb-1 block text-xs font-bold text-slate-600">Lampiran (Surat Dokter >2 hari wajib)</label>' +
        '<input id="toFile" type="file" accept="image/*,application/pdf" class="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs" /></div>' +

        '<button type="submit" class="w-full rounded-xl bg-brand hover:bg-brand-dark text-white font-extrabold text-sm py-3 transition cursor-pointer">Kirim Pengajuan</button>' +
      '</form>';

    openModal('Pengajuan Cuti / Izin / Sakit', html);

    var jenisEl = document.getElementById('toJenis');
    var uuWrap = document.getElementById('toKategoriUuWrap');
    jenisEl.addEventListener('change', function () {
      if (jenisEl.value === 'Cuti Khusus UU 27/2026') uuWrap.classList.remove('hidden');
      else uuWrap.classList.add('hidden');
    });

    var attachmentBase64 = '';
    var attachmentMime = 'image/jpeg';
    document.getElementById('toFile').addEventListener('change', function (e) {
      var file = e.target.files && e.target.files[0];
      if (!file) {
        attachmentBase64 = '';
        return;
      }
      attachmentMime = file.type || 'image/jpeg';
      if (file.type && file.type.indexOf('image/') === 0) {
        compressImageFile(file, 900, 0.8, function (dataUrl) { attachmentBase64 = dataUrl; });
      } else {
        var reader = new FileReader();
        reader.onload = function (ev) { attachmentBase64 = ev.target.result; };
        reader.readAsDataURL(file);
      }
    });

    document.getElementById('timeOffForm').addEventListener('submit', async function (e) {
      e.preventDefault();
      try {
        var res = await apiCall('submitLeave', {
          user_id: STATE.user.user_id,
          jenis_pengajuan: jenisEl.value,
          kategori_cuti_uu: jenisEl.value === 'Cuti Khusus UU 27/2026' ? document.getElementById('toKategoriUu').value : '',
          tanggal_mulai: document.getElementById('toStart').value,
          tanggal_selesai: document.getElementById('toEnd').value,
          keterangan: document.getElementById('toKet').value.trim(),
          lampiran_base64: attachmentBase64,
          lampiran_mime: attachmentMime
        }, 'Mengirim pengajuan...');
        closeModal();
        showToast(res.message || 'Pengajuan berhasil dikirim!', 'success');
        await refreshDashboard(STATE.user.user_id, true);
      } catch (err) {
        showToast(err.message, 'error');
      }
    });
  }

  function openOvertimeModal() {
    var u = STATE.user || {};
    var isOffice = String(u.kategori_jadwal || '').toLowerCase() === 'office';
    var today = (STATE.dashboard && STATE.dashboard.today && STATE.dashboard.today.tanggal) || new Date().toISOString().slice(0, 10);

    var html =
      '<form id="overtimeForm" class="space-y-3.5">' +
        '<div class="rounded-xl ' + (isOffice ? 'bg-amber-50 text-amber-900' : 'bg-blue-50 text-blue-900') + ' p-3 text-xs">' +
          (isOffice
            ? '<strong>Kategori Office:</strong> Akumulasi menit lembur yang di-approve di atas 420 menit (7 jam) akan otomatis dikonversi menjadi <strong>+1 hari Cuti Tahunan</strong>.'
            : '<strong>Kategori Non-Office (UU No. 27/2026):</strong> Maksimal 4 jam/hari dan 18 jam/minggu. Tarif dihitung otomatis (1/173 x Upah).') +
        '</div>' +

        '<div>' +
          '<label class="mb-1 block text-xs font-bold text-slate-600">Tanggal Lembur</label>' +
          '<input id="otDate" type="date" value="' + today + '" required class="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm" />' +
        '</div>' +

        '<div class="grid grid-cols-2 gap-3">' +
          '<div><label class="mb-1 block text-xs font-bold text-slate-600">Jam Mulai</label>' +
          '<input id="otStart" type="time" value="16:00" required class="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm" /></div>' +
          '<div><label class="mb-1 block text-xs font-bold text-slate-600">Jam Selesai</label>' +
          '<input id="otEnd" type="time" value="18:00" required class="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm" /></div>' +
        '</div>' +

        '<div id="otCalcPreview" class="rounded-xl bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-700">Durasi: 2.00 jam</div>' +

        '<div>' +
          '<label class="mb-1 block text-xs font-bold text-slate-600">Perintah Lembur Digital (Wajib)</label>' +
          '<input id="otOrder" type="text" required placeholder="Contoh: SPL-2026-1201 / Instruksi Kabag Operasional" class="w-full rounded-xl border border-slate-200 px-3 py-2.5 text-xs" />' +
        '</div>' +

        '<button type="submit" class="w-full rounded-xl bg-brand py-3 text-sm font-extrabold text-white hover:bg-brand-dark cursor-pointer">Ajukan Lembur</button>' +
      '</form>';

    openModal('Pengajuan Lembur (UU No. 27 Tahun 2026)', html);

    var sEl = document.getElementById('otStart');
    var eEl = document.getElementById('otEnd');
    var prevEl = document.getElementById('otCalcPreview');

    function calcPreview() {
      var p1 = sEl.value.split(':').map(Number);
      var p2 = eEl.value.split(':').map(Number);
      if (p1.length < 2 || p2.length < 2 || p1.some(isNaN) || p2.some(isNaN)) return;
      var m1 = p1[0] * 60 + p1[1];
      var m2 = p2[0] * 60 + p2[1];
      if (m2 <= m1) m2 += 1440;
      var hrs = ((m2 - m1) / 60).toFixed(2);
      var warn = Number(hrs) > 4 ? ' <span class="text-red-600">(Melebihi batas 4 jam/hari!)</span>' : '';
      prevEl.innerHTML = 'Estimasi Durasi: <strong>' + hrs + ' jam</strong>' + warn;
    }

    sEl.addEventListener('change', calcPreview);
    eEl.addEventListener('change', calcPreview);
    calcPreview();

    document.getElementById('overtimeForm').addEventListener('submit', async function (e) {
      e.preventDefault();
      try {
        var res = await apiCall('submitOvertime', {
          user_id: u.user_id,
          tanggal: document.getElementById('otDate').value,
          jam_mulai: sEl.value,
          jam_selesai: eEl.value,
          perintah_lembur: document.getElementById('otOrder').value.trim()
        }, 'Mengirim pengajuan lembur...');
        closeModal();
        showToast(res.message || 'Pengajuan lembur dikirim!', 'success');
        await refreshDashboard(u.user_id, true);
      } catch (err) {
        showToast(err.message, 'error');
      }
    });
  }

  function renderAdminChrome() {
    var u = STATE.user || {};
    var d = STATE.dashboard || {};
    var compName = (d.office && d.office.nama_perusahaan) || 'Admin Control Center';

    document.getElementById('adminSidebarCompany').textContent = compName;
    document.getElementById('adminTopAvatar').src = getAvatarUrl(u.foto_profil, u.nama_lengkap);
    document.getElementById('adminTopName').textContent = u.nama_lengkap || 'Administrator';

    var adm = d.admin || {};
    var pendCount = Number(adm.pending_leaves_count || 0) + Number(adm.pending_overtimes_count || 0);
    var badge = document.getElementById('adminApprovalBadge');
    if (badge) {
      if (pendCount > 0) {
        badge.textContent = pendCount;
        badge.classList.remove('hidden');
      } else {
        badge.classList.add('hidden');
      }
    }
  }

  function renderAdminSection(sectionName) {
    STATE.activeAdminSection = sectionName || 'Overview';
    if (STATE.adminMap) {
      STATE.adminMap.remove();
      STATE.adminMap = null;
      STATE.adminMarker = null;
      STATE.adminCircle = null;
    }

    document.querySelectorAll('.admin-nav-btn').forEach(function (btn) {
      btn.classList.toggle('active', btn.getAttribute('data-admin-section') === STATE.activeAdminSection);
    });

    var meta = {
      Overview: { title: 'Monitoring Real-time', sub: 'Ringkasan kehadiran & kepatuhan UU No. 27 Tahun 2026' },
      Approvals: { title: 'Approval Cuti & Lembur', sub: 'Persetujuan pengajuan cuti tahunan, cuti khusus, izin & lembur' },
      Attendance: { title: 'Rekap Absensi & PDF', sub: 'Audit kehadiran 3 titik, denda keterlambatan & potongan cuti' },
      Users: { title: 'Karyawan & Masa Kerja', sub: 'Kelola data pegawai, kategori jadwal, masa kerja & kuota cuti' },
      Holidays: { title: 'Kalender Libur', sub: 'Atur hari libur nasional & cuti bersama perusahaan' },
      OfficeMap: { title: 'Peta & Kop Kantor', sub: 'Konfigurasi identitas perusahaan, koordinat GPS & radius geofence' },
      Payroll: { title: 'Payroll & BPJS', sub: 'Kalkulasi gaji bersih, uang makan, lembur, BPJS & unduh slip PDF' },
      Announcements: { title: 'Pengumuman', sub: 'Kelola informasi & broadcast pengumuman untuk karyawan' }
    };

    var currentMeta = meta[STATE.activeAdminSection] || meta.Overview;
    document.getElementById('adminPageTitle').textContent = currentMeta.title;
    document.getElementById('adminPageSub').textContent = currentMeta.sub;

    var container = document.getElementById('adminMainContent');
    if (STATE.activeAdminSection === 'Overview') renderAdminOverview(container);
    else if (STATE.activeAdminSection === 'Approvals') renderAdminApprovals(container);
    else if (STATE.activeAdminSection === 'Attendance') renderAdminAttendance(container);
    else if (STATE.activeAdminSection === 'Users') renderAdminUsers(container);
    else if (STATE.activeAdminSection === 'Holidays') renderAdminHolidays(container);
    else if (STATE.activeAdminSection === 'OfficeMap') renderAdminOfficeMap(container);
    else if (STATE.activeAdminSection === 'Payroll') renderAdminPayroll(container);
    else if (STATE.activeAdminSection === 'Announcements') renderAdminAnnouncements(container);
  }

  function renderAdminOverview(container) {
    var d = STATE.dashboard || {};
    var adm = d.admin || {};
    var users = adm.users || [];
    var att = adm.all_attendance || [];
    var leaves = adm.all_leaves || [];
    var overtimes = adm.all_overtimes || [];

    var today = (d.today && d.today.tanggal) || new Date().toISOString().slice(0, 10);
    var activeUsers = users.filter(function (u) { return String(u.status_akun).toLowerCase() === 'aktif'; });
    var todayAtt = att.filter(function (a) { return String(a.tanggal) === today && a.jam_masuk; });
    var pendingAll = leaves.filter(function (l) { return l.status_approval === 'Pending'; }).length +
                     overtimes.filter(function (o) { return o.status_approval === 'Pending'; }).length;

    var monthPrefix = today.slice(0, 7);
    var monthlyFines = 0;
    att.forEach(function (a) {
      if (String(a.tanggal).indexOf(monthPrefix) === 0) {
        monthlyFines += Number(a.denda_telat || 0) + Number(a.denda_tidak_absen_masuk || 0) + Number(a.denda_tidak_absen_pulang || 0);
      }
    });

    container.innerHTML =
      '<div class="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">' +
        kpiCard('Karyawan Aktif', activeUsers.length + ' Orang', 'Total terdaftar: ' + users.length, 'text-slate-900') +
        kpiCard('Hadir Hari Ini (' + formatDateID(today) + ')', todayAtt.length + ' / ' + activeUsers.length, 'Status hari: ' + ((d.today && d.today.status_hari) || '-'), 'text-emerald-700') +
        kpiCard('Pending Approval', pendingAll + ' Pengajuan', 'Cuti/Izin & Lembur menunggu', 'text-amber-700') +
        kpiCard('Denda Absensi (' + monthPrefix + ')', formatRupiah(monthlyFines), 'Telat / Alpha / Lupa Pulang', 'text-brand') +
      '</div>' +

      '<div class="mt-6 rounded-2xl border border-slate-200/80 bg-white p-5 shadow-xs">' +
        '<div class="mb-3 flex items-center justify-between">' +
          '<h3 class="text-sm font-extrabold text-slate-800">Aktivitas Kehadiran Terbaru</h3>' +
          '<button type="button" id="ovGoAttendanceBtn" class="text-xs font-bold text-brand hover:underline cursor-pointer">Lihat Semua →</button>' +
        '</div>' +
        '<div class="overflow-x-auto">' +
          '<table class="w-full text-left text-xs">' +
            '<thead><tr class="border-b border-slate-100 text-slate-400">' +
              '<th class="py-2 pr-3">Tanggal</th><th class="py-2 pr-3">Karyawan</th><th class="py-2 pr-3">Jadwal / Shift</th>' +
              '<th class="py-2 pr-3">Masuk</th><th class="py-2 pr-3">Tengah</th><th class="py-2 pr-3">Pulang</th><th class="py-2">Denda</th>' +
            '</tr></thead>' +
            '<tbody class="divide-y divide-slate-100">' +
              att.slice(0, 10).map(function (r) {
                var denda = Number(r.denda_telat || 0) + Number(r.denda_tidak_absen_masuk || 0) + Number(r.denda_tidak_absen_pulang || 0);
                return (
                  '<tr>' +
                    '<td class="py-2.5 pr-3 font-semibold text-slate-700">' + escapeHtml(formatDateID(r.tanggal)) + '</td>' +
                    '<td class="py-2.5 pr-3"><div class="font-bold text-slate-800">' + escapeHtml(r.nama_lengkap) + '</div><div class="text-[10px] text-slate-400">' + escapeHtml(r.divisi) + '</div></td>' +
                    '<td class="py-2.5 pr-3">' + escapeHtml(r.kategori_jadwal) + ' (' + escapeHtml(r.shift) + ')</td>' +
                    '<td class="py-2.5 pr-3 font-semibold">' + escapeHtml(r.jam_masuk || '-') + '</td>' +
                    '<td class="py-2.5 pr-3">' + escapeHtml(r.jam_absen_tengah || '-') + '</td>' +
                    '<td class="py-2.5 pr-3 font-semibold">' + escapeHtml(r.jam_pulang || '-') + '</td>' +
                    '<td class="py-2.5 font-bold ' + (denda > 0 ? 'text-red-600' : 'text-slate-400') + '">' + formatRupiah(denda) + '</td>' +
                  '</tr>'
                );
              }).join('') +
            '</tbody>' +
          '</table>' +
        '</div>' +
      '</div>';

    document.getElementById('ovGoAttendanceBtn').addEventListener('click', function () {
      renderAdminSection('Attendance');
    });
  }

  function kpiCard(label, value, sub, valueCls) {
    return (
      '<div class="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-xs">' +
        '<p class="text-xs font-bold text-slate-400">' + escapeHtml(label) + '</p>' +
        '<p class="mt-1.5 text-2xl font-extrabold ' + valueCls + '">' + escapeHtml(value) + '</p>' +
        '<p class="mt-1 text-[11px] text-slate-500">' + escapeHtml(sub) + '</p>' +
      '</div>'
    );
  }

  function renderAdminUsers(container) {
    var users = (STATE.dashboard && STATE.dashboard.admin && STATE.dashboard.admin.users) || [];
    var currentYear = new Date().getFullYear();

    container.innerHTML =
      '<div class="mb-4 flex flex-wrap items-center justify-between gap-3">' +
        '<div class="flex flex-wrap items-center gap-2">' +
          '<button type="button" id="addEmployeeBtn" class="rounded-xl bg-brand px-4 py-2.5 text-xs font-bold text-white shadow-xs hover:bg-brand-dark cursor-pointer">+ Tambah Karyawan</button>' +
          '<button type="button" id="syncLeaveTopupBtn" class="rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-xs font-bold text-slate-700 hover:bg-slate-50 cursor-pointer">↻ Sinkron Kuota Cuti ' + currentYear + ' (Top-Up)</button>' +
          '<button type="button" id="syncLeaveResetBtn" class="rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs font-bold text-amber-900 hover:bg-amber-100 cursor-pointer">Reset Kuota Tahunan ' + currentYear + '</button>' +
        '</div>' +
        '<input id="empAdminFilter" type="text" placeholder="Cari nama / ID / divisi..." class="rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs focus:border-brand focus:outline-none" />' +
      '</div>' +

      '<div class="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-xs overflow-x-auto">' +
        '<table class="w-full text-left text-xs">' +
          '<thead><tr class="border-b border-slate-100 text-slate-400">' +
            '<th class="py-2.5 pr-3">ID / Nama</th><th class="py-2.5 pr-3">Divisi &amp; Jadwal</th><th class="py-2.5 pr-3">Masa Kerja</th>' +
            '<th class="py-2.5 pr-3">Cuti / Ist. Pjg</th><th class="py-2.5 pr-3">Gaji &amp; Makan</th><th class="py-2.5 pr-3">Status</th><th class="py-2.5">Aksi</th>' +
          '</tr></thead>' +
          '<tbody id="adminEmpTableBody" class="divide-y divide-slate-100"></tbody>' +
        '</table>' +
      '</div>';

    function drawTable() {
      var q = (document.getElementById('empAdminFilter').value || '').toLowerCase().trim();
      var filtered = users.filter(function (u) {
        return !q ||
          String(u.user_id).toLowerCase().indexOf(q) !== -1 ||
          String(u.nama_lengkap).toLowerCase().indexOf(q) !== -1 ||
          String(u.divisi).toLowerCase().indexOf(q) !== -1;
      });

      document.getElementById('adminEmpTableBody').innerHTML = filtered.map(function (u) {
        var idx = users.indexOf(u);
        return (
          '<tr>' +
            '<td class="py-3 pr-3"><div class="flex items-center gap-2.5">' +
              '<img src="' + escapeHtml(getAvatarUrl(u.foto_profil, u.nama_lengkap)) + '" class="h-9 w-9 rounded-full object-cover" />' +
              '<div><div class="font-bold text-slate-800">' + escapeHtml(u.nama_lengkap) + '</div><div class="text-[10px] text-slate-400">' + escapeHtml(u.user_id) + ' • ' + escapeHtml(u.jabatan) + '</div></div>' +
            '</div></td>' +
            '<td class="py-3 pr-3"><div class="font-semibold text-slate-700">' + escapeHtml(u.divisi) + '</div><div class="text-[10px] font-bold text-brand">' + escapeHtml(u.kategori_jadwal) + '</div></td>' +
            '<td class="py-3 pr-3 font-semibold text-slate-700">' + escapeHtml(u.masa_kerja_realtime || '-') + '</td>' +
            '<td class="py-3 pr-3"><div>Cuti: <strong>' + escapeHtml(u.sisa_cuti_tahunan || 0) + ' hr</strong></div><div class="text-[10px] text-slate-500">Ist. Pjg: ' + escapeHtml(u.hak_istirahat_panjang || 0) + ' hr</div></td>' +
            '<td class="py-3 pr-3"><div>Gapok: <strong>' + formatRupiah(u.gaji_pokok) + '</strong></div><div class="text-[10px] text-slate-500">Makan: ' + formatRupiah(u.uang_makan_harian) + '/hr</div></td>' +
            '<td class="py-3 pr-3"><span class="badge-pill ' + (String(u.status_akun).toLowerCase() === 'aktif' ? 'badge-approved' : 'badge-rejected') + '">' + escapeHtml(u.status_akun) + '</span></td>' +
            '<td class="py-3 space-x-1 whitespace-nowrap">' +
              '<button type="button" data-edit-emp="' + idx + '" class="rounded-lg bg-slate-100 px-2.5 py-1.5 text-[11px] font-bold text-slate-700 hover:bg-slate-200 cursor-pointer">Edit</button>' +
              '<button type="button" data-del-emp="' + escapeHtml(u.user_id) + '" class="rounded-lg bg-red-50 px-2.5 py-1.5 text-[11px] font-bold text-red-700 hover:bg-red-100 cursor-pointer">Nonaktif</button>' +
            '</td>' +
          '</tr>'
        );
      }).join('');

      document.querySelectorAll('[data-edit-emp]').forEach(function (b) {
        b.addEventListener('click', function () {
          openEmployeeFormModal(users[Number(b.getAttribute('data-edit-emp'))]);
        });
      });

      document.querySelectorAll('[data-del-emp]').forEach(function (b) {
        b.addEventListener('click', async function () {
          var uid = b.getAttribute('data-del-emp');
          if (!confirm('Nonaktifkan akun karyawan ' + uid + '?')) return;
          try {
            await apiCall('deleteUser', { actor_id: STATE.user.user_id, user_id: uid }, 'Menonaktifkan akun...');
            showToast('Akun karyawan dinonaktifkan.', 'success');
            await refreshDashboard(STATE.user.user_id, true);
          } catch (err) {
            showToast(err.message, 'error');
          }
        });
      });
    }

    document.getElementById('empAdminFilter').addEventListener('input', drawTable);
    document.getElementById('addEmployeeBtn').addEventListener('click', function () {
      openEmployeeFormModal(null);
    });

    document.getElementById('syncLeaveTopupBtn').addEventListener('click', async function () {
      try {
        var res = await apiCall('syncAnnualLeaveQuota', { actor_id: STATE.user.user_id, tahun: currentYear, mode: 'topup' }, 'Sinkronisasi kuota cuti...');
        showToast(res.message, 'success');
        await refreshDashboard(STATE.user.user_id, true);
      } catch (err) {
        showToast(err.message, 'error');
      }
    });

    document.getElementById('syncLeaveResetBtn').addEventListener('click', async function () {
      if (!confirm('Reset kuota cuti tahunan ' + currentYear + ' untuk seluruh karyawan aktif?')) return;
      try {
        var res = await apiCall('syncAnnualLeaveQuota', { actor_id: STATE.user.user_id, tahun: currentYear, mode: 'reset' }, 'Mereset kuota cuti...');
        showToast(res.message, 'success');
        await refreshDashboard(STATE.user.user_id, true);
      } catch (err) {
        showToast(err.message, 'error');
      }
    });

    drawTable();
  }

  function openEmployeeFormModal(emp) {
    var isEdit = Boolean(emp);
    var today = new Date().toISOString().slice(0, 10);

    var html =
      '<form id="empForm" class="grid grid-cols-1 gap-3 sm:grid-cols-2">' +
        '<div><label class="mb-1 block text-xs font-bold text-slate-600">User ID</label>' +
        '<input id="efUserId" type="text" required ' + (isEdit ? 'readonly' : '') + ' value="' + escapeHtml(isEdit ? emp.user_id : '') + '" placeholder="EMP002" class="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm ' + (isEdit ? 'bg-slate-100' : '') + '" /></div>' +

        '<div><label class="mb-1 block text-xs font-bold text-slate-600">Password ' + (isEdit ? '(Kosongkan jika tidak diubah)' : '') + '</label>' +
        '<input id="efPassword" type="password" ' + (isEdit ? '' : 'required') + ' placeholder="******" class="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm" /></div>' +

        '<div class="sm:col-span-2"><label class="mb-1 block text-xs font-bold text-slate-600">Nama Lengkap</label>' +
        '<input id="efNama" type="text" required value="' + escapeHtml(isEdit ? emp.nama_lengkap : '') + '" class="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm" /></div>' +

        '<div><label class="mb-1 block text-xs font-bold text-slate-600">Divisi</label>' +
        '<select id="efDivisi" class="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-semibold">' +
          DIVISI_LIST.map(function (dv) { return '<option value="' + escapeHtml(dv) + '" ' + (isEdit && emp.divisi === dv ? 'selected' : '') + '>' + escapeHtml(dv) + '</option>'; }).join('') +
        '</select></div>' +

        '<div><label class="mb-1 block text-xs font-bold text-slate-600">Kategori Jadwal</label>' +
        '<select id="efKategori" class="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-semibold">' +
          KATEGORI_JADWAL_LIST.map(function (kj) { return '<option value="' + escapeHtml(kj) + '" ' + (isEdit && emp.kategori_jadwal === kj ? 'selected' : '') + '>' + escapeHtml(kj) + '</option>'; }).join('') +
        '</select></div>' +

        '<div><label class="mb-1 block text-xs font-bold text-slate-600">Jabatan</label>' +
        '<input id="efJabatan" type="text" required value="' + escapeHtml(isEdit ? emp.jabatan : 'Staff') + '" class="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm" /></div>' +

        '<div><label class="mb-1 block text-xs font-bold text-slate-600">Tanggal Mulai Kerja</label>' +
        '<input id="efTglMulai" type="date" required value="' + escapeHtml(isEdit ? emp.tanggal_mulai_kerja : today) + '" class="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm" /></div>' +

        '<div><label class="mb-1 block text-xs font-bold text-slate-600">Gaji Pokok (Rp)</label>' +
        '<input id="efGapok" type="number" required value="' + escapeHtml(isEdit ? emp.gaji_pokok : 5000000) + '" class="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm" /></div>' +

        '<div><label class="mb-1 block text-xs font-bold text-slate-600">Tunjangan Tetap (Rp)</label>' +
        '<input id="efTunjangan" type="number" required value="' + escapeHtml(isEdit ? emp.tunjangan_tetap : 1000000) + '" class="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm" /></div>' +

        '<div><label class="mb-1 block text-xs font-bold text-slate-600">Uang Makan Harian (Rp)</label>' +
        '<input id="efUangMakan" type="number" required value="' + escapeHtml(isEdit ? emp.uang_makan_harian : 35000) + '" class="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm" /></div>' +

        '<div><label class="mb-1 block text-xs font-bold text-slate-600">Sisa Cuti Tahunan (Hari)</label>' +
        '<input id="efCuti" type="number" value="' + escapeHtml(isEdit ? emp.sisa_cuti_tahunan : 12) + '" class="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm" /></div>' +

        '<div><label class="mb-1 block text-xs font-bold text-slate-600">Role Akun</label>' +
        '<select id="efRole" class="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-semibold">' +
          '<option value="karyawan" ' + (!isEdit || emp.role !== 'admin' ? 'selected' : '') + '>karyawan</option>' +
          '<option value="admin" ' + (isEdit && emp.role === 'admin' ? 'selected' : '') + '>admin</option>' +
        '</select></div>' +

        '<div><label class="mb-1 block text-xs font-bold text-slate-600">Status Akun</label>' +
        '<select id="efStatus" class="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-semibold">' +
          '<option value="Aktif" ' + (!isEdit || emp.status_akun === 'Aktif' ? 'selected' : '') + '>Aktif</option>' +
          '<option value="Nonaktif" ' + (isEdit && emp.status_akun !== 'Aktif' ? 'selected' : '') + '>Nonaktif</option>' +
        '</select></div>' +

        '<div class="sm:col-span-2 pt-2">' +
          '<button type="submit" class="w-full rounded-xl bg-brand py-3 text-sm font-extrabold text-white hover:bg-brand-dark cursor-pointer">Simpan Data Karyawan</button>' +
        '</div>' +
      '</form>';

    openModal(isEdit ? 'Edit Karyawan (' + emp.user_id + ')' : 'Tambah Karyawan Baru', html, true);

    document.getElementById('empForm').addEventListener('submit', async function (e) {
      e.preventDefault();
      try {
        await apiCall('saveUser', {
          actor_id: STATE.user.user_id,
          user_id: document.getElementById('efUserId').value.trim(),
          password: document.getElementById('efPassword').value,
          nama_lengkap: document.getElementById('efNama').value.trim(),
          divisi: document.getElementById('efDivisi').value,
          kategori_jadwal: document.getElementById('efKategori').value,
          jabatan: document.getElementById('efJabatan').value.trim(),
          tanggal_mulai_kerja: document.getElementById('efTglMulai').value,
          gaji_pokok: Number(document.getElementById('efGapok').value || 0),
          tunjangan_tetap: Number(document.getElementById('efTunjangan').value || 0),
          uang_makan_harian: Number(document.getElementById('efUangMakan').value || 0),
          sisa_cuti_tahunan: Number(document.getElementById('efCuti').value || 0),
          role: document.getElementById('efRole').value,
          status_akun: document.getElementById('efStatus').value
        }, 'Menyimpan karyawan...');
        closeModal();
        showToast('Data karyawan berhasil disimpan.', 'success');
        await refreshDashboard(STATE.user.user_id, true);
      } catch (err) {
        showToast(err.message, 'error');
      }
    });
  }

  function renderAdminAttendance(container) {
    var rows = (STATE.dashboard && STATE.dashboard.admin && STATE.dashboard.admin.all_attendance) || [];
    var yesterday = new Date(Date.now() - 86400000).toISOString().slice(0, 10);

    container.innerHTML =
      '<div class="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200/80 bg-white p-4 shadow-xs">' +
        '<div class="flex flex-wrap items-center gap-2">' +
          '<input id="attAuditDate" type="date" value="' + yesterday + '" class="rounded-xl border border-slate-200 px-3 py-2 text-xs font-semibold" />' +
          '<button type="button" id="runAuditBtn" class="rounded-xl bg-brand px-4 py-2 text-xs font-bold text-white hover:bg-brand-dark cursor-pointer">Jalankan Audit Harian (Denda &amp; Cuti)</button>' +
        '</div>' +
        '<div class="flex flex-wrap items-center gap-2">' +
          '<input id="attFilterDate" type="date" class="rounded-xl border border-slate-200 px-3 py-2 text-xs" />' +
          '<select id="attFilterCat" class="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-semibold">' +
            '<option value="">Semua Jadwal</option>' +
            KATEGORI_JADWAL_LIST.map(function (k) { return '<option value="' + escapeHtml(k) + '">' + escapeHtml(k) + '</option>'; }).join('') +
          '</select>' +
        '</div>' +
      '</div>' +

      '<div class="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-xs overflow-x-auto">' +
        '<table class="w-full text-left text-xs">' +
          '<thead><tr class="border-b border-slate-100 text-slate-400">' +
            '<th class="py-2.5 pr-3">Tanggal</th><th class="py-2.5 pr-3">Karyawan</th><th class="py-2.5 pr-3">Shift</th>' +
            '<th class="py-2.5 pr-3">Masuk &amp; Foto</th><th class="py-2.5 pr-3">Tengah &amp; Foto</th><th class="py-2.5 pr-3">Pulang &amp; Foto</th>' +
            '<th class="py-2.5 pr-3">Telat / Denda</th><th class="py-2.5">Potong Cuti</th>' +
          '</tr></thead>' +
          '<tbody id="adminAttTableBody" class="divide-y divide-slate-100"></tbody>' +
        '</table>' +
      '</div>';

    function drawAttTable() {
      var fDate = document.getElementById('attFilterDate').value;
      var fCat = document.getElementById('attFilterCat').value;
      var filtered = rows.filter(function (r) {
        if (fDate && String(r.tanggal) !== fDate) return false;
        if (fCat && String(r.kategori_jadwal) !== fCat) return false;
        return true;
      });

      document.getElementById('adminAttTableBody').innerHTML = filtered.map(function (r) {
        var denda = Number(r.denda_telat || 0) + Number(r.denda_tidak_absen_masuk || 0) + Number(r.denda_tidak_absen_pulang || 0);
        return (
          '<tr>' +
            '<td class="py-2.5 pr-3 font-semibold">' + escapeHtml(formatDateID(r.tanggal)) + '<div class="text-[10px] text-slate-400">' + escapeHtml(r.status_hari) + '</div></td>' +
            '<td class="py-2.5 pr-3"><div class="font-bold text-slate-800">' + escapeHtml(r.nama_lengkap) + '</div><div class="text-[10px] text-slate-400">' + escapeHtml(r.kategori_jadwal) + '</div></td>' +
            '<td class="py-2.5 pr-3">' + escapeHtml(r.shift) + '</td>' +
            '<td class="py-2.5 pr-3"><div class="font-bold">' + escapeHtml(r.jam_masuk || '-') + '</div>' +
              '<div class="text-[10px] text-slate-500">' + escapeHtml(formatAttendanceSource(r.status_radius_masuk, r.lokasi_masuk)) + '</div>' +
              (r.foto_masuk ? '<button type="button" data-img-url="' + escapeHtml(r.foto_masuk) + '" data-img-title="Foto Masuk - ' + escapeHtml(r.nama_lengkap) + '" class="text-[10px] font-bold text-brand underline cursor-pointer">Lihat Foto</button>' : '') +
            '</td>' +
            '<td class="py-2.5 pr-3"><div>' + escapeHtml(r.jam_absen_tengah || '-') + '</div><div class="text-[10px] text-slate-500">' + escapeHtml(r.status_absen_tengah || '') + '</div>' +
              (r.foto_tengah ? '<button type="button" data-img-url="' + escapeHtml(r.foto_tengah) + '" data-img-title="Foto Tengah - ' + escapeHtml(r.nama_lengkap) + '" class="text-[10px] font-bold text-brand underline cursor-pointer">Lihat Foto</button>' : '') +
            '</td>' +
            '<td class="py-2.5 pr-3"><div class="font-bold">' + escapeHtml(r.jam_pulang || '-') + '</div>' +
              (r.foto_pulang ? '<button type="button" data-img-url="' + escapeHtml(r.foto_pulang) + '" data-img-title="Foto Pulang - ' + escapeHtml(r.nama_lengkap) + '" class="text-[10px] font-bold text-brand underline cursor-pointer">Lihat Foto</button>' : '') +
            '</td>' +
            '<td class="py-2.5 pr-3"><div>Telat: ' + escapeHtml(r.menit_terlambat || 0) + ' mnt</div><div class="font-bold ' + (denda > 0 ? 'text-red-600' : 'text-slate-400') + '">' + formatRupiah(denda) + '</div></td>' +
            '<td class="py-2.5 font-bold ' + (Number(r.potong_cuti_absen_tengah) > 0 ? 'text-amber-700' : 'text-slate-400') + '">' + (Number(r.potong_cuti_absen_tengah) > 0 ? '-' + r.potong_cuti_absen_tengah + ' hr' : '0') + '</td>' +
          '</tr>'
        );
      }).join('');

      document.querySelectorAll('[data-img-url]').forEach(function (btn) {
        btn.addEventListener('click', function () {
          openImageModal(btn.getAttribute('data-img-title'), btn.getAttribute('data-img-url'));
        });
      });
    }

    document.getElementById('attFilterDate').addEventListener('change', drawAttTable);
    document.getElementById('attFilterCat').addEventListener('change', drawAttTable);
    document.getElementById('runAuditBtn').addEventListener('click', async function () {
      var tgl = document.getElementById('attAuditDate').value;
      try {
        var res = await apiCall('auditDailyAttendance', { actor_id: STATE.user.user_id, tanggal: tgl }, 'Menjalankan audit harian...');
        showToast(res.message, 'success');
        await refreshDashboard(STATE.user.user_id, true);
      } catch (err) {
        showToast(err.message, 'error');
      }
    });

    drawAttTable();
  }

  function renderAdminApprovals(container) {
    var adm = (STATE.dashboard && STATE.dashboard.admin) || {};
    var leaves = adm.all_leaves || [];
    var overtimes = adm.all_overtimes || [];

    container.innerHTML =
      '<div class="space-y-6">' +
        '<div class="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-xs">' +
          '<h3 class="mb-3 text-sm font-extrabold text-slate-800">Pengajuan Cuti / Izin / Sakit (' + leaves.length + ')</h3>' +
          '<div class="space-y-2.5">' +
            (leaves.length === 0
              ? '<p class="text-xs text-slate-400">Belum ada pengajuan cuti/izin.</p>'
              : leaves.map(function (l) {
                  var bCls = statusBadgeClass(l.status_approval);
                  return (
                    '<div class="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-100 bg-slate-50/70 p-3.5 text-xs">' +
                      '<div class="space-y-0.5">' +
                        '<div class="flex items-center gap-2">' +
                          '<span class="font-extrabold text-slate-800">' + escapeHtml(l.nama_lengkap) + '</span>' +
                          '<span class="rounded-md bg-red-50 px-2 py-0.5 text-[10px] font-bold text-brand">' + escapeHtml(l.jenis_pengajuan) + '</span>' +
                          '<span class="badge-pill ' + bCls + '">' + escapeHtml(l.status_approval) + '</span>' +
                        '</div>' +
                        '<p class="text-slate-600">' + escapeHtml(formatDateID(l.tanggal_mulai)) + ' s.d. ' + escapeHtml(formatDateID(l.tanggal_selesai)) + ' • <strong>' + escapeHtml(l.jumlah_hari_kerja) + ' hari kerja</strong> ' +
                          (l.kategori_cuti_uu ? '• <span class="font-semibold text-blue-800">' + escapeHtml(l.kategori_cuti_uu) + '</span>' : '') + '</p>' +
                        '<p class="text-slate-500">Keterangan: ' + escapeHtml(l.keterangan || '-') + '</p>' +
                        (l.lampiran_url ? '<a href="' + escapeHtml(l.lampiran_url) + '" target="_blank" rel="noopener" class="inline-block font-bold text-brand underline">📎 Lihat Lampiran</a>' : '') +
                      '</div>' +
                      (l.status_approval === 'Pending'
                        ? '<div class="flex items-center gap-2">' +
                            '<button type="button" data-lv-act="Approved" data-lv-id="' + escapeHtml(l.pengajuan_id) + '" class="rounded-xl bg-emerald-600 px-3.5 py-2 font-bold text-white hover:bg-emerald-700 cursor-pointer">Approve</button>' +
                            '<button type="button" data-lv-act="Rejected" data-lv-id="' + escapeHtml(l.pengajuan_id) + '" class="rounded-xl bg-red-600 px-3.5 py-2 font-bold text-white hover:bg-red-700 cursor-pointer">Reject</button>' +
                          '</div>'
                        : '') +
                    '</div>'
                  );
                }).join('')) +
          '</div>' +
        '</div>' +

        '<div class="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-xs">' +
          '<h3 class="mb-3 text-sm font-extrabold text-slate-800">Pengajuan Lembur (' + overtimes.length + ')</h3>' +
          '<div class="space-y-2.5">' +
            (overtimes.length === 0
              ? '<p class="text-xs text-slate-400">Belum ada pengajuan lembur.</p>'
              : overtimes.map(function (o) {
                  var bCls = statusBadgeClass(o.status_approval);
                  var compStr = o.kategori_jadwal === 'Office'
                    ? 'Konversi Cuti Office: <strong>' + escapeHtml(o.konversi_cuti_office || 0) + ' hari</strong>'
                    : 'Estimasi/Upah Lembur: <strong>' + formatRupiah(o.upah_lembur_rp) + '</strong>';
                  return (
                    '<div class="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-100 bg-slate-50/70 p-3.5 text-xs">' +
                      '<div class="space-y-0.5">' +
                        '<div class="flex items-center gap-2">' +
                          '<span class="font-extrabold text-slate-800">' + escapeHtml(o.nama_lengkap) + '</span>' +
                          '<span class="rounded-md bg-slate-200/80 px-2 py-0.5 text-[10px] font-bold text-slate-700">' + escapeHtml(o.kategori_jadwal) + '</span>' +
                          '<span class="badge-pill ' + bCls + '">' + escapeHtml(o.status_approval) + '</span>' +
                        '</div>' +
                        '<p class="text-slate-600">' + escapeHtml(formatDateID(o.tanggal)) + ' (' + escapeHtml(o.jenis_hari) + ') • ' + escapeHtml(o.jam_mulai) + ' - ' + escapeHtml(o.jam_selesai) + ' • <strong>' + escapeHtml(o.total_jam_lembur) + ' jam</strong></p>' +
                        '<p class="text-slate-500">Perintah: ' + escapeHtml(o.perintah_lembur) + ' • ' + compStr + '</p>' +
                      '</div>' +
                      (o.status_approval === 'Pending'
                        ? '<div class="flex items-center gap-2">' +
                            '<button type="button" data-ot-act="Approved" data-ot-id="' + escapeHtml(o.lembur_id) + '" class="rounded-xl bg-emerald-600 px-3.5 py-2 font-bold text-white hover:bg-emerald-700 cursor-pointer">Approve</button>' +
                            '<button type="button" data-ot-act="Rejected" data-ot-id="' + escapeHtml(o.lembur_id) + '" class="rounded-xl bg-red-600 px-3.5 py-2 font-bold text-white hover:bg-red-700 cursor-pointer">Reject</button>' +
                          '</div>'
                        : '') +
                    '</div>'
                  );
                }).join('')) +
          '</div>' +
        '</div>' +
      '</div>';

    container.querySelectorAll('[data-lv-act]').forEach(function (btn) {
      btn.addEventListener('click', async function () {
        try {
          var res = await apiCall('approveLeave', {
            actor_id: STATE.user.user_id,
            pengajuan_id: btn.getAttribute('data-lv-id'),
            status_approval: btn.getAttribute('data-lv-act')
          }, 'Memproses persetujuan cuti/izin...');
          showToast(res.message, 'success');
          await refreshDashboard(STATE.user.user_id, true);
        } catch (err) {
          showToast(err.message, 'error');
        }
      });
    });

    container.querySelectorAll('[data-ot-act]').forEach(function (btn) {
      btn.addEventListener('click', async function () {
        try {
          var res = await apiCall('approveOvertime', {
            actor_id: STATE.user.user_id,
            lembur_id: btn.getAttribute('data-ot-id'),
            status_approval: btn.getAttribute('data-ot-act')
          }, 'Memproses persetujuan lembur...');
          showToast(res.message, 'success');
          await refreshDashboard(STATE.user.user_id, true);
        } catch (err) {
          showToast(err.message, 'error');
        }
      });
    });
  }

  function renderAdminHolidays(container) {
    var d = STATE.dashboard || {};
    var holidays = d.holidays || [];
    var today = (d.today && d.today.tanggal) || new Date().toISOString().slice(0, 10);

    container.innerHTML =
      '<div class="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-xs space-y-4">' +
        '<h3 class="text-sm font-extrabold text-slate-800">Kalender Libur Nasional &amp; Cuti Bersama</h3>' +
        '<form id="holidayForm" class="grid grid-cols-1 gap-3 sm:grid-cols-3">' +
          '<input id="holTgl" type="date" value="' + today + '" required class="rounded-xl border border-slate-200 px-3 py-2 text-xs" />' +
          '<input id="holKet" type="text" placeholder="Keterangan libur..." required class="rounded-xl border border-slate-200 px-3 py-2 text-xs" />' +
          '<select id="holJenis" class="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-semibold">' +
            '<option value="Libur Nasional">Libur Nasional</option>' +
            '<option value="Cuti Bersama">Cuti Bersama</option>' +
          '</select>' +
          '<button type="submit" class="sm:col-span-3 rounded-xl bg-slate-900 py-2.5 text-xs font-bold text-white hover:bg-slate-700 cursor-pointer">+ Tambah Hari Libur</button>' +
        '</form>' +
        '<div class="space-y-2">' +
          (!holidays.length
            ? '<p class="text-xs text-slate-400">Belum ada hari libur terdaftar.</p>'
            : holidays.map(function (h) {
                return (
                  '<div class="flex items-center justify-between rounded-xl bg-slate-50 px-3.5 py-2.5 text-xs border border-slate-100">' +
                    '<span><strong>' + escapeHtml(formatDateID(h.tanggal)) + '</strong> — ' + escapeHtml(h.keterangan_libur) + ' (' + escapeHtml(h.jenis_libur) + ')</span>' +
                    '<button type="button" data-del-hol="' + escapeHtml(h.libur_id) + '" class="font-bold text-red-600 hover:underline cursor-pointer">Hapus</button>' +
                  '</div>'
                );
              }).join('')) +
        '</div>' +
      '</div>';

    document.getElementById('holidayForm').addEventListener('submit', async function (e) {
      e.preventDefault();
      try {
        await apiCall('saveHoliday', {
          actor_id: STATE.user.user_id,
          tanggal: document.getElementById('holTgl').value,
          keterangan_libur: document.getElementById('holKet').value.trim(),
          jenis_libur: document.getElementById('holJenis').value
        }, 'Menyimpan hari libur...');
        showToast('Hari libur berhasil ditambahkan.', 'success');
        await refreshDashboard(STATE.user.user_id, true);
      } catch (err) {
        showToast(err.message, 'error');
      }
    });

    container.querySelectorAll('[data-del-hol]').forEach(function (btn) {
      btn.addEventListener('click', async function () {
        try {
          await apiCall('deleteHoliday', { actor_id: STATE.user.user_id, libur_id: btn.getAttribute('data-del-hol') }, 'Menghapus hari libur...');
          showToast('Hari libur dihapus.', 'success');
          await refreshDashboard(STATE.user.user_id, true);
        } catch (err) {
          showToast(err.message, 'error');
        }
      });
    });
  }

  function renderAdminOfficeMap(container) {
    var d = STATE.dashboard || {};
    var off = d.office || {
      nama_perusahaan: '',
      alamat_perusahaan: '',
      kontak_perusahaan: '',
      latitude: -2.2099,
      longitude: 113.9191,
      radius_meter: 150
    };

    container.innerHTML =
      '<div class="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-xs">' +
        '<h3 class="mb-3 text-sm font-extrabold text-slate-800">Kop Perusahaan &amp; Geofence Kantor</h3>' +
        '<form id="officeForm" class="space-y-3">' +
          '<div><label class="mb-1 block text-xs font-bold text-slate-600">Nama Perusahaan</label>' +
          '<input id="offNama" type="text" required value="' + escapeHtml(off.nama_perusahaan) + '" class="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm" /></div>' +
          '<div><label class="mb-1 block text-xs font-bold text-slate-600">Alamat Perusahaan</label>' +
          '<input id="offAlamat" type="text" required value="' + escapeHtml(off.alamat_perusahaan) + '" class="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm" /></div>' +
          '<div><label class="mb-1 block text-xs font-bold text-slate-600">Kontak Perusahaan</label>' +
          '<input id="offKontak" type="text" required value="' + escapeHtml(off.kontak_perusahaan) + '" class="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm" /></div>' +
          '<div class="grid grid-cols-1 gap-2 sm:grid-cols-3">' +
            '<div><label class="mb-1 block text-xs font-bold text-slate-600">Latitude</label>' +
            '<input id="offLat" type="number" step="any" required value="' + escapeHtml(off.latitude) + '" class="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs" /></div>' +
            '<div><label class="mb-1 block text-xs font-bold text-slate-600">Longitude</label>' +
            '<input id="offLng" type="number" step="any" required value="' + escapeHtml(off.longitude) + '" class="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs" /></div>' +
            '<div><label class="mb-1 block text-xs font-bold text-slate-600">Radius (Meter)</label>' +
            '<input id="offRad" type="number" required value="' + escapeHtml(off.radius_meter) + '" class="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs" /></div>' +
          '</div>' +
          '<div id="adminGeofenceMap" class="h-64 w-full rounded-2xl border border-slate-200"></div>' +
          '<button type="submit" class="w-full rounded-xl bg-brand py-2.5 text-xs font-extrabold text-white hover:bg-brand-dark cursor-pointer">Simpan Pengaturan Kantor</button>' +
        '</form>' +
      '</div>';

    setTimeout(function () {
      var mapEl = document.getElementById('adminGeofenceMap');
      if (!mapEl || typeof L === 'undefined') return;
      var lat = Number(document.getElementById('offLat').value || -2.2099);
      var lng = Number(document.getElementById('offLng').value || 113.9191);
      var rad = Number(document.getElementById('offRad').value || 150);
      STATE.adminMap = L.map('adminGeofenceMap').setView([lat, lng], 15);
      L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', { attribution: '&copy; OpenStreetMap' }).addTo(STATE.adminMap);
      STATE.adminMarker = L.marker([lat, lng], { draggable: true }).addTo(STATE.adminMap);
      STATE.adminCircle = L.circle([lat, lng], { radius: rad, color: '#C82333', fillColor: '#C82333', fillOpacity: 0.15 }).addTo(STATE.adminMap);

      STATE.adminMarker.on('dragend', function () {
        var p = STATE.adminMarker.getLatLng();
        document.getElementById('offLat').value = p.lat.toFixed(6);
        document.getElementById('offLng').value = p.lng.toFixed(6);
        STATE.adminCircle.setLatLng(p);
      });
      STATE.adminMap.on('click', function (ev) {
        document.getElementById('offLat').value = ev.latlng.lat.toFixed(6);
        document.getElementById('offLng').value = ev.latlng.lng.toFixed(6);
        STATE.adminMarker.setLatLng(ev.latlng);
        STATE.adminCircle.setLatLng(ev.latlng);
      });
      document.getElementById('offRad').addEventListener('input', function () {
        STATE.adminCircle.setRadius(Number(this.value || 100));
      });
    }, 100);

    document.getElementById('officeForm').addEventListener('submit', async function (e) {
      e.preventDefault();
      try {
        await apiCall('saveOfficeSettings', {
          actor_id: STATE.user.user_id,
          nama_perusahaan: document.getElementById('offNama').value.trim(),
          alamat_perusahaan: document.getElementById('offAlamat').value.trim(),
          kontak_perusahaan: document.getElementById('offKontak').value.trim(),
          latitude: Number(document.getElementById('offLat').value),
          longitude: Number(document.getElementById('offLng').value),
          radius_meter: Number(document.getElementById('offRad').value)
        }, 'Menyimpan pengaturan kantor...');
        showToast('Pengaturan kantor berhasil disimpan.', 'success');
        await refreshDashboard(STATE.user.user_id, true);
      } catch (err) {
        showToast(err.message, 'error');
      }
    });
  }

  function renderAdminAnnouncements(container) {
    var announcements = (STATE.dashboard && STATE.dashboard.announcements) || [];

    container.innerHTML =
      '<div class="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-xs space-y-4">' +
        '<h3 class="text-sm font-extrabold text-slate-800">Broadcast Pengumuman Karyawan</h3>' +
        '<form id="annForm" class="space-y-2.5">' +
          '<input id="annJudul" type="text" placeholder="Judul pengumuman..." required class="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs" />' +
          '<textarea id="annIsi" rows="2" placeholder="Isi pengumuman..." required class="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs"></textarea>' +
          '<button type="submit" class="w-full rounded-xl bg-brand py-2.5 text-xs font-bold text-white hover:bg-brand-dark cursor-pointer">Publikasikan Pengumuman</button>' +
        '</form>' +
        '<div class="space-y-2">' +
          (!announcements.length
            ? '<p class="text-xs text-slate-400">Belum ada pengumuman dipublikasikan.</p>'
            : announcements.map(function (a) {
                return (
                  '<div class="flex items-start justify-between gap-2 rounded-xl bg-slate-50 px-3.5 py-2.5 text-xs border border-slate-100">' +
                    '<div><p class="font-bold text-slate-800">' + escapeHtml(a.judul) + '</p><p class="text-[11px] text-slate-500 mt-0.5">' + escapeHtml(a.isi) + '</p></div>' +
                    '<button type="button" data-del-ann="' + escapeHtml(a.info_id) + '" class="font-bold text-red-600 hover:underline cursor-pointer">Hapus</button>' +
                  '</div>'
                );
              }).join('')) +
        '</div>' +
      '</div>';

    document.getElementById('annForm').addEventListener('submit', async function (e) {
      e.preventDefault();
      try {
        await apiCall('saveAnnouncement', {
          actor_id: STATE.user.user_id,
          judul: document.getElementById('annJudul').value.trim(),
          isi: document.getElementById('annIsi').value.trim()
        }, 'Mempublikasikan pengumuman...');
        showToast('Pengumuman dipublikasikan.', 'success');
        await refreshDashboard(STATE.user.user_id, true);
      } catch (err) {
        showToast(err.message, 'error');
      }
    });

    container.querySelectorAll('[data-del-ann]').forEach(function (btn) {
      btn.addEventListener('click', async function () {
        try {
          await apiCall('deleteAnnouncement', { actor_id: STATE.user.user_id, info_id: btn.getAttribute('data-del-ann') }, 'Menghapus pengumuman...');
          showToast('Pengumuman dihapus.', 'success');
          await refreshDashboard(STATE.user.user_id, true);
        } catch (err) {
          showToast(err.message, 'error');
        }
      });
    });
  }

  function renderAdminPayroll(container) {
    var payrolls = (STATE.dashboard && STATE.dashboard.admin && STATE.dashboard.admin.all_payrolls) || [];
    var currentYM = new Date().toISOString().slice(0, 7);

    container.innerHTML =
      '<div class="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200/80 bg-white p-4 shadow-xs">' +
        '<div class="flex flex-wrap items-center gap-2">' +
          '<input id="payPeriodeInput" type="month" value="' + currentYM + '" class="rounded-xl border border-slate-200 px-3 py-2 text-xs font-bold" />' +
          '<input id="payPotLainInput" type="number" value="0" placeholder="Potongan Lain (Rp)" class="w-40 rounded-xl border border-slate-200 px-3 py-2 text-xs" />' +
          '<button type="button" id="genPayrollBtn" class="rounded-xl bg-brand px-4 py-2 text-xs font-bold text-white hover:bg-brand-dark cursor-pointer">Generate Payroll Periode</button>' +
        '</div>' +
        '<span class="text-[11px] text-slate-500">BPJS: Kes 1% (cap 12jt), JHT 2%, JP 1% (cap 11.086.300)</span>' +
      '</div>' +

      '<div class="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-xs overflow-x-auto">' +
        '<table class="w-full text-left text-xs">' +
          '<thead><tr class="border-b border-slate-100 text-slate-400">' +
            '<th class="py-2.5 pr-3">Periode / Karyawan</th><th class="py-2.5 pr-3">Hari Efektif / Sakit</th>' +
            '<th class="py-2.5 pr-3">Gapok + Tunj + Makan + Lembur</th><th class="py-2.5 pr-3">Potongan (BPJS + Denda)</th>' +
            '<th class="py-2.5 pr-3">Gaji Bersih</th><th class="py-2.5">Slip PDF</th>' +
          '</tr></thead>' +
          '<tbody id="adminPayTableBody" class="divide-y divide-slate-100">' +
            (payrolls.length === 0
              ? '<tr><td colspan="6" class="py-6 text-center text-slate-400">Belum ada data payroll. Klik "Generate Payroll Periode".</td></tr>'
              : payrolls.map(function (p, idx) {
                  var totalPot = Number(p.pot_bpjs_kesehatan_1pct || 0) + Number(p.pot_bpjs_jht_2pct || 0) +
                                 Number(p.pot_bpjs_jp_1pct || 0) + Number(p.denda_absensi_rp || 0) + Number(p.potongan_lain || 0);
                  return (
                    '<tr>' +
                      '<td class="py-3 pr-3"><div class="font-bold text-slate-800">' + escapeHtml(p.nama_lengkap) + '</div><div class="text-[10px] text-slate-400">' + escapeHtml(p.periode) + ' • ' + escapeHtml(p.jabatan) + '</div></td>' +
                      '<td class="py-3 pr-3"><div>Efektif: <strong>' + escapeHtml(p.hari_kerja_efektif) + ' hr</strong></div><div class="text-[10px] text-slate-500">Sakit Potong Makan: ' + escapeHtml(p.hari_sakit_potong_makan) + ' hr</div></td>' +
                      '<td class="py-3 pr-3"><div>Gapok: ' + formatRupiah(p.gaji_pokok) + ' + Tunj: ' + formatRupiah(p.tunjangan_tetap) + '</div><div class="text-[10px] text-emerald-700 font-semibold">Makan: ' + formatRupiah(p.total_uang_makan) + ' • Lembur: ' + formatRupiah(p.total_upah_lembur) + '</div></td>' +
                      '<td class="py-3 pr-3 font-semibold text-red-600">-' + formatRupiah(totalPot) + '</td>' +
                      '<td class="py-3 pr-3 text-sm font-extrabold text-slate-900">' + formatRupiah(p.total_gaji_bersih) + '</td>' +
                      '<td class="py-3"><button type="button" data-dl-adm-payslip="' + idx + '" class="rounded-lg bg-slate-900 px-3 py-1.5 text-[11px] font-bold text-white hover:bg-slate-700 cursor-pointer">Download PDF</button></td>' +
                    '</tr>'
                  );
                }).join('')) +
          '</tbody>' +
        '</table>' +
      '</div>';

    document.getElementById('genPayrollBtn').addEventListener('click', async function () {
      var periode = document.getElementById('payPeriodeInput').value;
      var potLain = Number(document.getElementById('payPotLainInput').value || 0);
      if (!periode) {
        showToast('Pilih periode bulan terlebih dahulu.', 'error');
        return;
      }
      try {
        var res = await apiCall('generatePayroll', {
          actor_id: STATE.user.user_id,
          periode: periode,
          potongan_lain: potLain
        }, 'Menghitung payroll periode ' + periode + '...');
        showToast(res.message, 'success');
        await refreshDashboard(STATE.user.user_id, true);
      } catch (err) {
        showToast(err.message, 'error');
      }
    });

    container.querySelectorAll('[data-dl-adm-payslip]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var p = payrolls[Number(btn.getAttribute('data-dl-adm-payslip'))];
        exportPayslipPDF(p, STATE.dashboard && STATE.dashboard.office);
      });
    });
  }

  function exportPayslipPDF(p, office) {
    if (!p) return;
    if (!window.jspdf || !window.jspdf.jsPDF) {
      showToast('Library jsPDF belum termuat. Periksa koneksi internet.', 'error');
      return;
    }

    var doc = new window.jspdf.jsPDF({ unit: 'mm', format: 'a4' });
    var compName = (office && office.nama_perusahaan) || 'PT TALENTAX NUSANTARA';
    var compAddr = (office && office.alamat_perusahaan) || '-';
    var compContact = (office && office.kontak_perusahaan) || '-';

    doc.setFillColor(200, 35, 51);
    doc.rect(0, 0, 210, 32, 'F');
    doc.setTextColor(255, 255, 255);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(15);
    doc.text(compName.toUpperCase(), 14, 13);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.5);
    doc.text(compAddr, 14, 20);
    doc.text('Kontak: ' + compContact, 14, 26);

    doc.setTextColor(30, 41, 59);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(13);
    doc.text('SLIP GAJI KARYAWAN (PAYSLIP)', 14, 43);
    doc.setFontSize(10);
    doc.text('Periode: ' + String(p.periode || '-'), 196, 43, { align: 'right' });

    doc.setDrawColor(203, 213, 225);
    doc.line(14, 46, 196, 46);

    doc.setFontSize(9.5);
    doc.setFont('helvetica', 'normal');
    doc.text('Nama Karyawan : ' + String(p.nama_lengkap || '-') + ' (' + String(p.user_id || '-') + ')', 14, 53);
    doc.text('Divisi / Jabatan : ' + String(p.divisi || '-') + ' / ' + String(p.jabatan || '-'), 14, 59);
    doc.text('Hari Kerja Efektif : ' + String(p.hari_kerja_efektif || 0) + ' hari', 120, 53);
    doc.text('Izin Sakit (Pot. Makan): ' + String(p.hari_sakit_potong_makan || 0) + ' hari', 120, 59);

    var y = 70;
    doc.setFillColor(241, 245, 249);
    doc.rect(14, y - 5, 182, 7, 'F');
    doc.setFont('helvetica', 'bold');
    doc.text('PENERIMAAN (EARNINGS)', 16, y);
    doc.text('JUMLAH', 194, y, { align: 'right' });

    y += 8;
    doc.setFont('helvetica', 'normal');
    var earnings = [
      ['Gaji Pokok', p.gaji_pokok],
      ['Tunjangan Tetap', p.tunjangan_tetap],
      ['Total Uang Makan (' + (p.hari_kerja_efektif || 0) + ' hari)', p.total_uang_makan],
      ['Total Upah Lembur', p.total_upah_lembur]
    ];
    earnings.forEach(function (item) {
      doc.text(item[0], 16, y);
      doc.text(formatRupiah(item[1]), 194, y, { align: 'right' });
      y += 6.5;
    });

    var gross = Number(p.gaji_pokok || 0) + Number(p.tunjangan_tetap || 0) + Number(p.total_uang_makan || 0) + Number(p.total_upah_lembur || 0);
    doc.setFont('helvetica', 'bold');
    doc.text('Total Penerimaan Kotor', 16, y + 1);
    doc.text(formatRupiah(gross), 194, y + 1, { align: 'right' });

    y += 12;
    doc.setFillColor(254, 242, 242);
    doc.rect(14, y - 5, 182, 7, 'F');
    doc.setTextColor(185, 28, 28);
    doc.text('POTONGAN (DEDUCTIONS)', 16, y);
    doc.text('JUMLAH', 194, y, { align: 'right' });

    y += 8;
    doc.setTextColor(30, 41, 59);
    doc.setFont('helvetica', 'normal');
    var deductions = [
      ['BPJS Kesehatan (1%)', p.pot_bpjs_kesehatan_1pct],
      ['BPJS JHT (2%)', p.pot_bpjs_jht_2pct],
      ['BPJS Jaminan Pensiun (1%)', p.pot_bpjs_jp_1pct],
      ['Denda Absensi (Telat / Alpha / Pulang)', p.denda_absensi_rp],
      ['Potongan Lain-lain', p.potongan_lain]
    ];
    deductions.forEach(function (item) {
      doc.text(item[0], 16, y);
      doc.text('- ' + formatRupiah(item[1]), 194, y, { align: 'right' });
      y += 6.5;
    });

    var totDed = Number(p.pot_bpjs_kesehatan_1pct || 0) + Number(p.pot_bpjs_jht_2pct || 0) +
                 Number(p.pot_bpjs_jp_1pct || 0) + Number(p.denda_absensi_rp || 0) + Number(p.potongan_lain || 0);
    doc.setFont('helvetica', 'bold');
    doc.text('Total Potongan', 16, y + 1);
    doc.text('- ' + formatRupiah(totDed), 194, y + 1, { align: 'right' });

    y += 14;
    doc.setFillColor(15, 23, 42);
    doc.rect(14, y - 6, 182, 11, 'F');
    doc.setTextColor(255, 255, 255);
    doc.setFontSize(11);
    doc.text('GAJI BERSIH DITERIMA (TAKE HOME PAY)', 18, y + 1);
    doc.text(formatRupiah(p.total_gaji_bersih), 192, y + 1, { align: 'right' });

    doc.setTextColor(100, 116, 139);
    doc.setFontSize(8);
    doc.setFont('helvetica', 'italic');
    doc.text('Dokumen ini diterbitkan secara resmi oleh sistem TalentaX HRIS.', 14, 282);

    doc.save('Slip_Gaji_' + String(p.user_id || 'EMP') + '_' + String(p.periode || 'Periode') + '.pdf');
  }

  document.addEventListener('DOMContentLoaded', initApp);
})();