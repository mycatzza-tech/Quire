if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js').catch(() => {});
  });
}

(async function() {
  const KEYS = {
    NOTES: 'quire_notes_v1',
    LABELS: 'quire_labels_v1',
    APP_PASS: 'quire_pass_v1',
    APP_LOCK_ON: 'quire_lock_enabled_v1',
    VAULT_CODE: 'quire_vault_code_v1',
    THEME: 'quire_theme_v1',
    GRID: 'quire_grid_view_v1'
  };

  // Dedicated IndexedDB Storage + Persistent Storage Protection
  const DB_NAME = 'QuireDeviceDB';
  const STORE_NAME = 'app_data';
  let dbInstance = null;
  let mem = {};

  function openDB() {
    return new Promise((resolve) => {
      if (!window.indexedDB) return resolve(null);
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = (e) => {
        const db = e.target.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) db.createObjectStore(STORE_NAME);
      };
      req.onsuccess = (e) => resolve(e.target.result);
      req.onerror = () => resolve(null);
    });
  }

  async function initStorage() {
    if (navigator.storage && navigator.storage.persist) {
      try { await navigator.storage.persist(); } catch (e) {}
    }
    dbInstance = await openDB();
    if (dbInstance) {
      await new Promise((resolve) => {
        const tx = dbInstance.transaction(STORE_NAME, 'readonly');
        const req = tx.objectStore(STORE_NAME).openCursor();
        req.onsuccess = (e) => {
          const cursor = e.target.result;
          if (cursor) {
            mem[cursor.key] = cursor.value;
            cursor.continue();
          } else {
            resolve();
          }
        };
        req.onerror = () => resolve();
      });
    }
    Object.values(KEYS).forEach((k) => {
      try {
        const v = localStorage.getItem(k);
        if (v !== null && mem[k] === undefined) setStore(k, v);
      } catch (e) {}
    });
  }

  function getStore(k) {
    if (mem[k] !== undefined) return mem[k];
    try { return localStorage.getItem(k); } catch (e) { return null; }
  }

  function setStore(k, v) {
    mem[k] = v;
    try { localStorage.setItem(k, v); } catch (e) {}
    if (dbInstance) {
      try {
        const tx = dbInstance.transaction(STORE_NAME, 'readwrite');
        tx.objectStore(STORE_NAME).put(v, k);
      } catch (e) {}
    }
  }

  await initStorage();

  // State
  let notes = [];
  let labels = [];
  let currentFilter = 'notes'; // 'notes', 'archive', 'trash', 'vault', or 'label:<name>'
  let activeNoteId = null;
  let selectedIds = new Set();
  let isGridView = getStore(KEYS.GRID) === 'true';

  const defaultNotes = [
    {
      id: '1',
      title: 'How Quire works',
      body: 'Notes stay safely on this device. Tap the eye icon to hide/archive, pin to keep on top, or long-press any note to select multiple.',
      items: [],
      isChecklist: false,
      label: '',
      updatedAt: Date.now(),
      pinned: true,
      archived: false,
      trashed: false,
      locked: false
    },
    {
      id: '2',
      title: 'Quick Gym & Daily Tasks',
      body: '',
      items: [
        { text: 'Morning workout', done: true },
        { text: 'Buy groceries', done: false },
        { text: 'Read 20 pages', done: false }
      ],
      isChecklist: true,
      label: '',
      updatedAt: Date.now() - 86400000,
      pinned: false,
      archived: false,
      trashed: false,
      locked: false
    }
  ];

  function loadData() {
    try {
      const rawN = getStore(KEYS.NOTES);
      notes = rawN ? JSON.parse(rawN) : defaultNotes;
      notes = notes.map(n => ({
        items: [],
        isChecklist: false,
        label: '',
        pinned: false,
        archived: false,
        trashed: false,
        locked: false,
        ...n
      }));
      if (!rawN) saveNotes();
    } catch (e) {
      notes = defaultNotes;
    }

    try {
      const rawL = getStore(KEYS.LABELS);
      labels = rawL ? JSON.parse(rawL) : ['Work', 'Personal'];
    } catch (e) {
      labels = ['Work', 'Personal'];
    }
  }

  function saveNotes() { setStore(KEYS.NOTES, JSON.stringify(notes)); }
  function saveLabels() { setStore(KEYS.LABELS, JSON.stringify(labels)); }

  // Toast helper
  let toastTimer = null;
  function showToast(msg) {
    const t = document.getElementById('toast');
    t.textContent = msg;
    t.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => t.classList.remove('show'), 2200);
  }

  // Theme (AMOLED Black vs Warm Light)
  const themeMeta = document.getElementById('themeColorMeta');
  const boxThemeSub = document.getElementById('boxThemeSub');
  const boxThemeIcon = document.getElementById('boxThemeIcon');

  function applyTheme(theme) {
    if (theme === 'dark') {
      document.documentElement.setAttribute('data-theme', 'dark');
      themeMeta.setAttribute('content', '#000000');
      boxThemeSub.textContent = 'AMOLED';
      boxThemeIcon.innerHTML = '<circle cx="12" cy="12" r="5"></circle><line x1="12" y1="1" x2="12" y2="3"></line><line x1="12" y1="21" x2="12" y2="23"></line><line x1="4.22" y1="4.22" x2="5.64" y2="5.64"></line><line x1="18.36" y1="18.36" x2="19.78" y2="19.78"></line><line x1="1" y1="12" x2="3" y2="12"></line><line x1="21" y1="12" x2="23" y2="12"></line><line x1="4.22" y1="19.78" x2="5.64" y2="18.36"></line><line x1="18.36" y1="5.64" x2="19.78" y2="4.22"></line>';
    } else {
      document.documentElement.removeAttribute('data-theme');
      themeMeta.setAttribute('content', '#F4F1EA');
      boxThemeSub.textContent = 'Light';
      boxThemeIcon.innerHTML = '<path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"></path>';
    }
    setStore(KEYS.THEME, theme);
  }

  applyTheme(getStore(KEYS.THEME) || 'dark');

  document.getElementById('boxThemeBtn').addEventListener('click', () => {
    const isDark = document.documentElement.getAttribute('data-theme') === 'dark';
    applyTheme(isDark ? 'light' : 'dark');
  });

  // Grid / Row Toggle inside Search Bar
  const viewToggleIcon = document.getElementById('viewToggleIcon');
  function updateGridIcon() {
    if (isGridView) {
      viewToggleIcon.innerHTML = '<line x1="8" y1="6" x2="21" y2="6"></line><line x1="8" y1="12" x2="21" y2="12"></line><line x1="8" y1="18" x2="21" y2="18"></line><line x1="3" y1="6" x2="3.01" y2="6"></line><line x1="3" y1="12" x2="3.01" y2="12"></line><line x1="3" y1="18" x2="3.01" y2="18"></line>';
    } else {
      viewToggleIcon.innerHTML = '<rect x="3" y="3" width="7" height="7" rx="1"></rect><rect x="14" y="3" width="7" height="7" rx="1"></rect><rect x="14" y="14" width="7" height="7" rx="1"></rect><rect x="3" y="14" width="7" height="7" rx="1"></rect>';
    }
  }
  updateGridIcon();

  document.getElementById('viewToggleBtn').addEventListener('click', () => {
    isGridView = !isGridView;
    setStore(KEYS.GRID, String(isGridView));
    updateGridIcon();
    renderNotes();
  });

  // Views & Mobile Back Button Navigation
  const lockView = document.getElementById('lockView');
  const listView = document.getElementById('listView');
  const editorView = document.getElementById('editorView');
  const drawerPanel = document.getElementById('drawerPanel');
  const drawerBackdrop = document.getElementById('drawerBackdrop');

  function showView(v) {
    [lockView, listView, editorView].forEach(el => el.classList.remove('active'));
    v.classList.add('active');
  }

  function openDrawer() {
    syncDrawerStatus();
    renderDrawerLabels();
    drawerBackdrop.classList.add('open');
    drawerPanel.classList.add('open');
    history.pushState({ ui: 'drawer' }, '');
  }

  function closeDrawer(fromPop) {
    drawerBackdrop.classList.remove('open');
    drawerPanel.classList.remove('open');
    if (!fromPop && history.state && history.state.ui === 'drawer') history.back();
  }

  document.getElementById('menuBtn').addEventListener('click', openDrawer);
  drawerBackdrop.addEventListener('click', () => closeDrawer(false));

  function exitEditorToList() {
    if (activeNoteId) {
      const idx = notes.findIndex(n => n.id === activeNoteId);
      if (idx !== -1) {
        const n = notes[idx];
        const hasTitle = n.title.trim().length > 0;
        const hasBody = n.isChecklist
          ? n.items.some(it => it.text.trim().length > 0)
          : n.body.trim().length > 0;
        if (!hasTitle && !hasBody) {
          notes.splice(idx, 1);
          saveNotes();
        }
      }
      activeNoteId = null;
    }
    renderNotes();
    showView(listView);
  }

  window.addEventListener('popstate', () => {
    const openModals = document.querySelectorAll('.modal-backdrop.open');
    if (openModals.length > 0) {
      openModals.forEach(m => m.classList.remove('open'));
      return;
    }
    if (drawerPanel.classList.contains('open')) {
      closeDrawer(true);
      return;
    }
    if (selectedIds.size > 0) {
      clearSelection();
      return;
    }
    if (editorView.classList.contains('active')) {
      exitEditorToList();
    }
  });

  // App Lock Screen
  function isAppLockOn() {
    return getStore(KEYS.APP_LOCK_ON) === 'true' && Boolean(getStore(KEYS.APP_PASS));
  }

  function showAppLockScreen() {
    const inp = document.getElementById('lockInput');
    document.getElementById('lockError').textContent = '';
    inp.value = '';
    showView(lockView);
    setTimeout(() => inp.focus(), 100);
  }

  document.getElementById('lockSubmitBtn').addEventListener('click', () => {
    const inp = document.getElementById('lockInput');
    const err = document.getElementById('lockError');
    if (inp.value.trim() === getStore(KEYS.APP_PASS)) {
      openMainList();
    } else {
      err.textContent = 'Incorrect password.';
      inp.value = '';
      inp.focus();
    }
  });

  document.getElementById('lockInput').addEventListener('keydown', (e) => {
    if (e.key === 'Enter') document.getElementById('lockSubmitBtn').click();
  });

  // Sidebar 6 Boxes Logic
  function syncDrawerStatus() {
    document.getElementById('boxAppLockSub').textContent = isAppLockOn() ? 'ON' : 'OFF';
    document.getElementById('boxVaultSub').textContent = getStore(KEYS.VAULT_CODE) ? 'Set' : 'Not set';
  }

  // Box 2: App Lock Modal
  const appLockModal = document.getElementById('appLockModal');
  const appLockToggle = document.getElementById('appLockToggle');

  function syncAppLockModalUI() {
    const on = appLockToggle.checked;
    const hasPass = Boolean(getStore(KEYS.APP_PASS));
    document.getElementById('appLockSubText').textContent = on ? 'Password required at startup' : 'Currently OFF';
    document.getElementById('appLockPassBox').style.display = on ? 'block' : 'none';
    document.getElementById('currAppPassField').style.display = (on && hasPass) ? 'block' : 'none';
    document.getElementById('newAppPassLabel').textContent = hasPass ? 'New Password (optional)' : 'Create App Password';
  }

  appLockToggle.addEventListener('change', syncAppLockModalUI);

  document.getElementById('boxAppLockBtn').addEventListener('click', () => {
    closeDrawer(true);
    appLockToggle.checked = isAppLockOn();
    document.getElementById('currAppPassInput').value = '';
    document.getElementById('newAppPassInput').value = '';
    document.getElementById('appLockModalErr').textContent = '';
    syncAppLockModalUI();
    appLockModal.classList.add('open');
    history.pushState({ ui: 'modal' }, '');
  });

  document.getElementById('cancelAppLockModal').addEventListener('click', () => {
    appLockModal.classList.remove('open');
    if (history.state && history.state.ui === 'modal') history.back();
  });

  document.getElementById('saveAppLockModal').addEventListener('click', () => {
    const wantOn = appLockToggle.checked;
    const existing = getStore(KEYS.APP_PASS);
    const curr = document.getElementById('currAppPassInput').value.trim();
    const next = document.getElementById('newAppPassInput').value.trim();
    const err = document.getElementById('appLockModalErr');
    err.textContent = '';

    if (!wantOn) {
      setStore(KEYS.APP_LOCK_ON, 'false');
      syncDrawerStatus();
      appLockModal.classList.remove('open');
      showToast('App Lock turned OFF');
      return;
    }

    if (!existing) {
      if (next.length < 3) {
        err.textContent = 'Password must be at least 3 characters.';
        return;
      }
      setStore(KEYS.APP_PASS, next);
      setStore(KEYS.APP_LOCK_ON, 'true');
    } else {
      if (next) {
        if (curr !== existing) {
          err.textContent = 'Current password is incorrect.';
          return;
        }
        if (next.length < 3) {
          err.textContent = 'New password must be at least 3 characters.';
          return;
        }
        setStore(KEYS.APP_PASS, next);
      }
      setStore(KEYS.APP_LOCK_ON, 'true');
    }
    syncDrawerStatus();
    appLockModal.classList.remove('open');
    showToast('App Lock enabled');
  });

  // Box 3: Secret Vault Code Modal
  const vaultCodeModal = document.getElementById('vaultCodeModal');
  document.getElementById('boxVaultCodeBtn').addEventListener('click', () => {
    closeDrawer(true);
    const hasVault = Boolean(getStore(KEYS.VAULT_CODE));
    document.getElementById('currVaultField').style.display = hasVault ? 'block' : 'none';
    document.getElementById('newVaultLabel').textContent = hasVault ? 'New Secret Vault Code' : 'Create Secret Vault Code';
    document.getElementById('currVaultInput').value = '';
    document.getElementById('newVaultInput').value = '';
    document.getElementById('vaultModalErr').textContent = '';
    vaultCodeModal.classList.add('open');
    history.pushState({ ui: 'modal' }, '');
  });

  document.getElementById('cancelVaultModal').addEventListener('click', () => {
    vaultCodeModal.classList.remove('open');
    if (history.state && history.state.ui === 'modal') history.back();
  });

  document.getElementById('saveVaultModal').addEventListener('click', () => {
    const existing = getStore(KEYS.VAULT_CODE);
    const curr = document.getElementById('currVaultInput').value.trim();
    const next = document.getElementById('newVaultInput').value.trim();
    const err = document.getElementById('vaultModalErr');
    err.textContent = '';

    if (existing && curr !== existing) {
      err.textContent = 'Current vault code is incorrect.';
      return;
    }
    if (next.length < 3) {
      err.textContent = 'Code must be at least 3 characters.';
      return;
    }
    setStore(KEYS.VAULT_CODE, next);
    syncDrawerStatus();
    vaultCodeModal.classList.remove('open');
    showToast('Vault code saved');
  });

  // Box 4 & 5: Export & Import Notes
  document.getElementById('boxExportBtn').addEventListener('click', () => {
    closeDrawer(true);
    const payload = JSON.stringify({ notes, labels }, null, 2);
    const blob = new Blob([payload], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'quire-notes-backup.json';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    showToast('Notes exported');
  });

  const importFileInput = document.getElementById('importFileInput');
  document.getElementById('boxImportBtn').addEventListener('click', () => {
    closeDrawer(true);
    importFileInput.click();
  });

  importFileInput.addEventListener('change', (e) => {
    const file = e.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (ev) => {
      try {
        const data = JSON.parse(ev.target.result);
        if (Array.isArray(data)) {
          notes = data;
        } else if (data && Array.isArray(data.notes)) {
          notes = data.notes;
          if (Array.isArray(data.labels)) labels = data.labels;
        } else {
          showToast('Invalid backup file');
          return;
        }
        saveNotes();
        saveLabels();
        renderNotes();
        showToast('Notes imported');
      } catch (err) {
        showToast('Could not read file');
      }
    };
    reader.readAsText(file);
    importFileInput.value = '';
  });

  // Box 6: Lock Now
  document.getElementById('boxLockNowBtn').addEventListener('click', () => {
    closeDrawer(true);
    if (!getStore(KEYS.APP_PASS)) {
      appLockToggle.checked = true;
      syncAppLockModalUI();
      appLockModal.classList.add('open');
      showToast('Set an app password first');
    } else {
      setStore(KEYS.APP_LOCK_ON, 'true');
      showAppLockScreen();
    }
  });

  // Drawer Navigation & Labels
  function setNavFilter(filter) {
    currentFilter = filter;
    clearSelection();
    document.querySelectorAll('.drawer-item').forEach(btn => {
      btn.classList.toggle('active-nav', btn.dataset.nav === filter);
    });
    const splitRow = document.getElementById('actionSplitRow');
    splitRow.style.display = (filter === 'notes' || filter.startsWith('label:')) ? 'grid' : 'none';
    renderNotes();
  }

  document.querySelectorAll('.drawer-item[data-nav]').forEach(btn => {
    btn.addEventListener('click', () => {
      closeDrawer(true);
      document.getElementById('searchInput').value = '';
      setNavFilter(btn.dataset.nav);
    });
  });

  function renderDrawerLabels() {
    const list = document.getElementById('drawerLabelsList');
    list.innerHTML = '';
    labels.forEach(lbl => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'drawer-item' + (currentFilter === 'label:' + lbl ? ' active-nav' : '');
      btn.dataset.nav = 'label:' + lbl;
      btn.innerHTML = '<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M20.59 13.41l-7.17 7.17a2 2 0 0 1-2.83 0L2 12V2h10l8.59 8.59a2 2 0 0 1 0 2.82z"></path><line x1="7" y1="7" x2="7.01" y2="7"></line></svg>' + lbl;
      btn.addEventListener('click', () => {
        closeDrawer(true);
        document.getElementById('searchInput').value = '';
        setNavFilter('label:' + lbl);
      });
      list.appendChild(btn);
    });
  }

  const labelModal = document.getElementById('labelModal');
  document.getElementById('createLabelBtn').addEventListener('click', () => {
    closeDrawer(true);
    document.getElementById('newLabelNameInput').value = '';
    labelModal.classList.add('open');
    history.pushState({ ui: 'modal' }, '');
  });

  document.getElementById('cancelLabelModal').addEventListener('click', () => {
    labelModal.classList.remove('open');
    if (history.state && history.state.ui === 'modal') history.back();
  });

  document.getElementById('saveLabelModal').addEventListener('click', () => {
    const name = document.getElementById('newLabelNameInput').value.trim();
    if (name && !labels.includes(name)) {
      labels.push(name);
      saveLabels();
      showToast('Label "' + name + '" created');
    }
    labelModal.classList.remove('open');
  });

  // Long-Press Multi-Select Bar
  const normalTopBar = document.getElementById('normalTopBar');
  const selectionBar = document.getElementById('selectionBar');
  const selectedCountText = document.getElementById('selectedCountText');

  function updateSelectionUI() {
    if (selectedIds.size > 0) {
      normalTopBar.style.display = 'none';
      selectionBar.classList.add('active');
      selectedCountText.textContent = selectedIds.size + ' selected';
    } else {
      selectionBar.classList.remove('active');
      normalTopBar.style.display = 'flex';
    }
  }

  function toggleSelectNote(id) {
    if (selectedIds.has(id)) selectedIds.delete(id);
    else selectedIds.add(id);
    updateSelectionUI();
    renderNotes();
  }

  function clearSelection() {
    selectedIds.clear();
    updateSelectionUI();
    renderNotes();
  }

  document.getElementById('closeSelectBtn').addEventListener('click', clearSelection);

  document.getElementById('selLockBtn').addEventListener('click', () => {
    if (!getStore(KEYS.VAULT_CODE)) {
      clearSelection();
      showToast('Set a Vault Code in the menu first');
      return;
    }
    selectedIds.forEach(id => {
      const n = notes.find(x => x.id === id);
      if (n) n.locked = !n.locked;
    });
    saveNotes();
    showToast('Updated Vault lock');
    clearSelection();
  });

  document.getElementById('selArchiveBtn').addEventListener('click', () => {
    selectedIds.forEach(id => {
      const n = notes.find(x => x.id === id);
      if (n) n.archived = !n.archived;
    });
    saveNotes();
    showToast(currentFilter === 'archive' ? 'Unarchived' : 'Archived');
    clearSelection();
  });

  document.getElementById('selShareBtn').addEventListener('click', () => {
    const texts = [];
    selectedIds.forEach(id => {
      const n = notes.find(x => x.id === id);
      if (n) texts.push(formatNoteShareText(n));
    });
    shareText(texts.join('

---

'));
    clearSelection();
  });

  document.getElementById('selDeleteBtn').addEventListener('click', () => {
    selectedIds.forEach(id => {
      const idx = notes.findIndex(x => x.id === id);
      if (idx !== -1) {
        if (notes[idx].trashed) notes.splice(idx, 1);
        else notes[idx].trashed = true;
      }
    });
    saveNotes();
    showToast(currentFilter === 'trash' ? 'Permanently deleted' : 'Moved to Deleted');
    clearSelection();
  });

  // Share helper
  function formatNoteShareText(n) {
    const body = n.isChecklist
      ? n.items.map(i => (i.done ? '[x] ' : '[ ] ') + i.text).join('
')
      : n.body;
    return (n.title ? n.title + '
' : '') + body;
  }

  function shareText(text) {
    if (navigator.share) {
      navigator.share({ text }).catch(() => {});
    } else if (navigator.clipboard) {
      navigator.clipboard.writeText(text).then(() => showToast('Copied to clipboard'));
    }
  }

  // Rendering Notes & Search (including Secret Vault Code trigger)
  const searchInput = document.getElementById('searchInput');
  const notesContainer = document.getElementById('notesContainer');
  const notesCount = document.getElementById('notesCount');
  const currentSectionTitle = document.getElementById('currentSectionTitle');

  function formatDate(ts) {
    return new Date(ts).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
  }

  function createNoteCard(note) {
    const card = document.createElement('div');
    card.className = 'note-card' + (selectedIds.has(note.id) ? ' selected' : '');

    const top = document.createElement('div');
    top.className = 'note-card-top';

    const leftGroup = document.createElement('div');
    leftGroup.className = 'note-left-group';

    // Left Eye-Off / Archive button
    const hideBtn = document.createElement('button');
    hideBtn.type = 'button';
    hideBtn.className = 'card-mini-btn';
    hideBtn.title = note.archived ? 'Unhide note' : 'Archive / Hide';
    hideBtn.innerHTML = '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94"></path><path d="M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19"></path><line x1="1" y1="1" x2="23" y2="23"></line></svg>';
    hideBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      note.archived = !note.archived;
      saveNotes();
      renderNotes();
      showToast(note.archived ? 'Note archived' : 'Note restored');
    });

    const title = document.createElement('div');
    title.className = 'note-title';
    title.textContent = note.title || (note.isChecklist ? 'Checklist' : 'Untitled');

    leftGroup.appendChild(hideBtn);
    leftGroup.appendChild(title);

    const rightMeta = document.createElement('div');
    rightMeta.className = 'note-right-meta';

    const date = document.createElement('span');
    date.className = 'note-date';
    date.textContent = formatDate(note.updatedAt);

    // Right Pin button
    const pinBtn = document.createElement('button');
    pinBtn.type = 'button';
    pinBtn.className = 'card-mini-btn' + (note.pinned ? ' pinned' : '');
    pinBtn.title = note.pinned ? 'Unpin' : 'Pin';
    pinBtn.innerHTML = '<svg width="14" height="14" viewBox="0 0 24 24" fill="' + (note.pinned ? 'currentColor' : 'none') + '" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="12" y1="17" x2="12" y2="22"></line><path d="M5 17h14v-1.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V6h1a2 2 0 0 0 0-4H8a2 2 0 0 0 0 4h1v4.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24Z"></path></svg>';
    pinBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      note.pinned = !note.pinned;
      saveNotes();
      renderNotes();
    });

    rightMeta.appendChild(date);
    rightMeta.appendChild(pinBtn);
    top.appendChild(leftGroup);
    top.appendChild(rightMeta);

    const preview = document.createElement('div');
    preview.className = 'note-preview';
    if (note.isChecklist) {
      const lines = note.items.slice(0, 4).map(it => (it.done ? '☑ ' : '☐ ') + it.text);
      preview.textContent = lines.join('
') || 'Empty checklist';
    } else {
      preview.textContent = note.body || 'No additional text';
    }

    card.appendChild(top);
    card.appendChild(preview);

    if (note.label) {
      const chip = document.createElement('span');
      chip.className = 'note-label-chip';
      chip.textContent = note.label;
      card.appendChild(chip);
    }

    // Long-press detection for selection
    let pressTimer = null;
    let didLongPress = false;

    card.addEventListener('pointerdown', () => {
      didLongPress = false;
      pressTimer = setTimeout(() => {
        didLongPress = true;
        toggleSelectNote(note.id);
      }, 420);
    });
    card.addEventListener('pointerup', () => clearTimeout(pressTimer));
    card.addEventListener('pointerleave', () => clearTimeout(pressTimer));
    card.addEventListener('pointercancel', () => clearTimeout(pressTimer));

    card.addEventListener('click', () => {
      if (didLongPress) return;
      if (selectedIds.size > 0) {
        toggleSelectNote(note.id);
      } else {
        openEditor(note.id);
      }
    });

    return card;
  }

  function renderNotes() {
    const rawQuery = searchInput.value.trim();
    const vaultCode = getStore(KEYS.VAULT_CODE);
    const isVaultUnlock = vaultCode && rawQuery === vaultCode;

    let visible = [];
    if (isVaultUnlock) {
      currentSectionTitle.textContent = 'Secret Vault';
      visible = notes.filter(n => n.locked && !n.trashed);
    } else {
      const q = rawQuery.toLowerCase();
      if (currentFilter === 'archive') {
        currentSectionTitle.textContent = 'Archive';
        visible = notes.filter(n => n.archived && !n.trashed && !n.locked);
      } else if (currentFilter === 'trash') {
        currentSectionTitle.textContent = 'Deleted';
        visible = notes.filter(n => n.trashed);
      } else if (currentFilter.startsWith('label:')) {
        const lbl = currentFilter.slice(6);
        currentSectionTitle.textContent = lbl;
        visible = notes.filter(n => n.label === lbl && !n.archived && !n.trashed && !n.locked);
      } else {
        currentSectionTitle.textContent = 'Notes';
        visible = notes.filter(n => !n.archived && !n.trashed && !n.locked);
      }

      if (q) {
        visible = visible.filter(n => {
          const inTitle = (n.title || '').toLowerCase().includes(q);
          const inBody = (n.body || '').toLowerCase().includes(q);
          const inItems = (n.items || []).some(i => i.text.toLowerCase().includes(q));
          return inTitle || inBody || inItems;
        });
      }
    }

    visible.sort((a, b) => b.updatedAt - a.updatedAt);
    notesCount.textContent = visible.length + (visible.length === 1 ? ' note' : ' notes');
    notesContainer.innerHTML = '';

    if (visible.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'empty-state';
      empty.textContent = isVaultUnlock
        ? 'No locked notes in Vault yet.'
        : (rawQuery ? 'No matching notes.' : 'No notes here yet.');
      notesContainer.appendChild(empty);
      return;
    }

    const pinned = visible.filter(n => n.pinned);
    const others = visible.filter(n => !n.pinned);

    if (pinned.length > 0) {
      const pLbl = document.createElement('div');
      pLbl.className = 'section-divider';
      pLbl.textContent = 'Pinned';
      notesContainer.appendChild(pLbl);

      const pList = document.createElement('div');
      pList.className = 'notes-list' + (isGridView ? ' grid-view' : '');
      pinned.forEach(n => pList.appendChild(createNoteCard(n)));
      notesContainer.appendChild(pList);
    }

    if (others.length > 0) {
      if (pinned.length > 0) {
        const oLbl = document.createElement('div');
        oLbl.className = 'section-divider';
        oLbl.textContent = 'Others';
        notesContainer.appendChild(oLbl);
      }
      const oList = document.createElement('div');
      oList.className = 'notes-list' + (isGridView ? ' grid-view' : '');
      others.forEach(n => oList.appendChild(createNoteCard(n)));
      notesContainer.appendChild(oList);
    }
  }

  searchInput.addEventListener('input', renderNotes);

  // Editor Logic (Notes + Checklists + Vault Lock)
  const editorTitle = document.getElementById('editorTitle');
  const editorBody = document.getElementById('editorBody');
  const editorDate = document.getElementById('editorDate');
  const editorLabelSelect = document.getElementById('editorLabelSelect');
  const checklistEditor = document.getElementById('checklistEditor');
  const checklistItems = document.getElementById('checklistItems');

  function populateEditorLabels(selectedLabel) {
    editorLabelSelect.innerHTML = '<option value="">No label</option>';
    labels.forEach(l => {
      const opt = document.createElement('option');
      opt.value = l;
      opt.textContent = l;
      if (l === selectedLabel) opt.selected = true;
      editorLabelSelect.appendChild(opt);
    });
  }

  function renderChecklistEditor(note) {
    checklistItems.innerHTML = '';
    note.items.forEach((item, idx) => {
      const row = document.createElement('div');
      row.className = 'check-item' + (item.done ? ' done' : '');

      const cb = document.createElement('input');
      cb.type = 'checkbox';
      cb.checked = item.done;
      cb.addEventListener('change', () => {
        item.done = cb.checked;
        row.classList.toggle('done', item.done);
        note.updatedAt = Date.now();
        saveNotes();
      });

      const txt = document.createElement('input');
      txt.type = 'text';
      txt.value = item.text;
      txt.placeholder = 'List item';
      txt.addEventListener('input', () => {
        item.text = txt.value;
        note.updatedAt = Date.now();
        saveNotes();
      });
      txt.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          note.items.splice(idx + 1, 0, { text: '', done: false });
          saveNotes();
          renderChecklistEditor(note);
          const inputs = checklistItems.querySelectorAll('input[type="text"]');
          if (inputs[idx + 1]) inputs[idx + 1].focus();
        }
      });

      const del = document.createElement('button');
      del.type = 'button';
      del.className = 'check-del-btn';
      del.innerHTML = '&times;';
      del.addEventListener('click', () => {
        note.items.splice(idx, 1);
        saveNotes();
        renderChecklistEditor(note);
      });

      row.appendChild(cb);
      row.appendChild(txt);
      row.appendChild(del);
      checklistItems.appendChild(row);
    });
  }

  document.getElementById('addCheckItemBtn').addEventListener('click', () => {
    const note = notes.find(n => n.id === activeNoteId);
    if (!note) return;
    note.items.push({ text: '', done: false });
    saveNotes();
    renderChecklistEditor(note);
    const inputs = checklistItems.querySelectorAll('input[type="text"]');
    if (inputs.length) inputs[inputs.length - 1].focus();
  });

  function openEditor(id) {
    activeNoteId = id;
    const note = notes.find(n => n.id === id);
    if (!note) return;

    editorTitle.value = note.title;
    editorDate.textContent = 'Edited ' + formatDate(note.updatedAt);
    populateEditorLabels(note.label);

    if (note.isChecklist) {
      editorBody.style.display = 'none';
      checklistEditor.style.display = 'flex';
      renderChecklistEditor(note);
    } else {
      checklistEditor.style.display = 'none';
      editorBody.style.display = 'block';
      editorBody.value = note.body;
    }

    showView(editorView);
    history.pushState({ ui: 'editor' }, '');
  }

  document.getElementById('newNoteBtn').addEventListener('click', () => {
    const lbl = currentFilter.startsWith('label:') ? currentFilter.slice(6) : '';
    const n = {
      id: String(Date.now()),
      title: '',
      body: '',
      items: [],
      isChecklist: false,
      label: lbl,
      updatedAt: Date.now(),
      pinned: false,
      archived: false,
      trashed: false,
      locked: false
    };
    notes.unshift(n);
    saveNotes();
    openEditor(n.id);
    setTimeout(() => editorTitle.focus(), 80);
  });

  document.getElementById('newChecklistBtn').addEventListener('click', () => {
    const lbl = currentFilter.startsWith('label:') ? currentFilter.slice(6) : '';
    const n = {
      id: String(Date.now()),
      title: '',
      body: '',
      items: [{ text: '', done: false }],
      isChecklist: true,
      label: lbl,
      updatedAt: Date.now(),
      pinned: false,
      archived: false,
      trashed: false,
      locked: false
    };
    notes.unshift(n);
    saveNotes();
    openEditor(n.id);
    setTimeout(() => {
      const first = checklistItems.querySelector('input[type="text"]');
      if (first) first.focus();
    }, 80);
  });

  function syncEditorText() {
    const note = notes.find(n => n.id === activeNoteId);
    if (!note) return;
    note.title = editorTitle.value;
    if (!note.isChecklist) note.body = editorBody.value;
    note.updatedAt = Date.now();
    saveNotes();
  }

  editorTitle.addEventListener('input', syncEditorText);
  editorBody.addEventListener('input', syncEditorText);
  editorLabelSelect.addEventListener('change', () => {
    const note = notes.find(n => n.id === activeNoteId);
    if (note) {
      note.label = editorLabelSelect.value;
      saveNotes();
    }
  });

  document.getElementById('editorVaultBtn').addEventListener('click', () => {
    const note = notes.find(n => n.id === activeNoteId);
    if (!note) return;
    if (!getStore(KEYS.VAULT_CODE)) {
      showToast('Set a Vault Code in the menu first');
      return;
    }
    note.locked = !note.locked;
    saveNotes();
    showToast(note.locked ? 'Locked in Secret Vault' : 'Unlocked from Vault');
    if (history.state && history.state.ui === 'editor') history.back();
    else exitEditorToList();
  });

  document.getElementById('editorArchiveBtn').addEventListener('click', () => {
    const note = notes.find(n => n.id === activeNoteId);
    if (!note) return;
    note.archived = !note.archived;
    saveNotes();
    showToast(note.archived ? 'Archived' : 'Unarchived');
    if (history.state && history.state.ui === 'editor') history.back();
    else exitEditorToList();
  });

  document.getElementById('editorPinBtn').addEventListener('click', () => {
    const note = notes.find(n => n.id === activeNoteId);
    if (!note) return;
    note.pinned = !note.pinned;
    saveNotes();
    showToast(note.pinned ? 'Pinned' : 'Unpinned');
  });

  document.getElementById('editorShareBtn').addEventListener('click', () => {
    const note = notes.find(n => n.id === activeNoteId);
    if (note) shareText(formatNoteShareText(note));
  });

  document.getElementById('editorDeleteBtn').addEventListener('click', () => {
    const idx = notes.findIndex(n => n.id === activeNoteId);
    if (idx !== -1) {
      if (notes[idx].trashed) notes.splice(idx, 1);
      else notes[idx].trashed = true;
      saveNotes();
      showToast('Moved to Deleted');
    }
    activeNoteId = null;
    if (history.state && history.state.ui === 'editor') history.back();
    else exitEditorToList();
  });

  document.getElementById('editorBackBtn').addEventListener('click', () => {
    if (history.state && history.state.ui === 'editor') history.back();
    else exitEditorToList();
  });

  function openMainList() {
    loadData();
    syncDrawerStatus();
    renderNotes();
    showView(listView);
  }

  if (isAppLockOn()) {
    showAppLockScreen();
  } else {
    openMainList();
  }
})();
