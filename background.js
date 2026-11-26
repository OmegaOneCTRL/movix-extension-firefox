/* Actualise le lien primaire, l’infobulle et l'icône personnalisée. */
const ADDRESS_URL = 'https://movix.online/address.json';
const CACHE_KEY = 'movix_primary';
const ALARM_NAME = 'refresh-primary';
const REFRESH_MINUTES = 10;
let inFlight = null;

// Support multi-navigateurs (Firefox 'browser' ou Chrome 'chrome')
const browserAPI = globalThis.browser || globalThis.chrome;
const actionAPI = browserAPI.action || browserAPI.browserAction;

function webUrl(value) {
  try {
    const url = new URL(value);
    return ['https:', 'http:'].includes(url.protocol) && !url.username && !url.password
      ? url.href : null;
  } catch (_) { return null; }
}

function normalizeData(data) {
  const primary = webUrl(data?.primary?.url);
  if (!primary) throw new Error('Aucune adresse primaire HTTP(S) valide.');
  const active = (Array.isArray(data.active) ? data.active : []).flatMap(item => {
    const url = webUrl(item?.url);
    return url ? [{ url, label: String(item.label || new URL(url).hostname) }] : [];
  });
  return { primary: { url: primary }, active };
}

async function readCache() {
  const stored = (await browserAPI.storage.local.get(CACHE_KEY))[CACHE_KEY];
  if (!stored || !Number.isFinite(stored.checkedAt)) return null;
  try { return { ...stored, data: normalizeData(stored.data) }; }
  catch (_) { return null; }
}

async function setTooltip(cache, stale = false) {
  const title = cache
    ? `Movix – ${stale ? 'Dernier lien primaire connu (actualisation indisponible)' : 'Lien primaire'}\n${cache.data.primary.url}\nRécupéré le ${new Date(cache.checkedAt).toLocaleString('fr-FR')}`
    : 'Movix – Lien primaire indisponible. Cliquez pour réessayer.';
  if (actionAPI?.setTitle) {
    await actionAPI.setTitle({ title });
  }
}

/* ── Gestion de l'icône personnalisée (Dépôt / URL) ──────────────── */
async function dataUrlToImageDataDict(dataUrl) {
  const res = await fetch(dataUrl);
  const blob = await res.blob();
  const bitmap = await createImageBitmap(blob);
  const sizes = [16, 48, 128];
  const dict = {};
  for (const s of sizes) {
    let canvas;
    if (typeof OffscreenCanvas !== 'undefined') {
      canvas = new OffscreenCanvas(s, s);
    } else if (typeof document !== 'undefined') {
      canvas = document.createElement('canvas');
    }
    if (!canvas) continue;
    canvas.width = s;
    canvas.height = s;
    const ctx = canvas.getContext('2d');
    ctx.clearRect(0, 0, s, s);
    ctx.drawImage(bitmap, 0, 0, s, s);
    dict[s] = ctx.getImageData(0, 0, s, s);
  }
  return dict;
}

async function applyCustomIcon(dataUrl) {
  if (!actionAPI?.setIcon) return;
  const imageData = await dataUrlToImageDataDict(dataUrl);
  await actionAPI.setIcon({ imageData });
}

async function resetDefaultIcon() {
  if (!actionAPI?.setIcon) return;
  await actionAPI.setIcon({
    path: {
      "16": "icons/icon16.png",
      "48": "icons/icon48.png",
      "128": "icons/icon128.png"
    }
  });
}

async function fetchIconAsDataUrl(url) {
  const res = await fetch(url, { cache: 'no-store' });
  if (!res.ok) throw new Error(`Impossible de télécharger l'image (HTTP ${res.status})`);
  const blob = await res.blob();
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => resolve(reader.result);
    reader.onerror = () => reject(new Error('Erreur de conversion de l’image'));
    reader.readAsDataURL(blob);
  });
}

async function updateCustomIconFromUrl(url, autoUpdate = false) {
  const dataUrl = await fetchIconAsDataUrl(url);
  await browserAPI.storage.local.set({
    movix_custom_icon_url: url,
    movix_custom_icon_data: dataUrl,
    movix_custom_icon_auto_update: Boolean(autoUpdate),
    movix_custom_icon_updated_at: Date.now()
  });
  await applyCustomIcon(dataUrl);
  return { ok: true, dataUrl };
}

async function syncCustomIconIfConfigured() {
  try {
    const data = await browserAPI.storage.local.get([
      'movix_custom_icon_url',
      'movix_custom_icon_data',
      'movix_custom_icon_auto_update'
    ]);
    if (data.movix_custom_icon_url && data.movix_custom_icon_auto_update) {
      try {
        const newDataUrl = await fetchIconAsDataUrl(data.movix_custom_icon_url);
        if (newDataUrl !== data.movix_custom_icon_data) {
          await browserAPI.storage.local.set({
            movix_custom_icon_data: newDataUrl,
            movix_custom_icon_updated_at: Date.now()
          });
          await applyCustomIcon(newDataUrl);
          return;
        }
      } catch (syncErr) {
        console.warn('Movix : impossible d’actualiser l’icône depuis le dépôt :', syncErr);
      }
    }
    if (data.movix_custom_icon_data) {
      await applyCustomIcon(data.movix_custom_icon_data);
    }
  } catch (err) {
    console.warn('Movix : erreur de chargement de l’icône personnalisée :', err);
  }
}

function refreshPrimary() {
  if (inFlight) return inFlight;
  inFlight = (async () => {
    try {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 12000);
      let data;
      try {
        const response = await fetch(ADDRESS_URL, { cache: 'no-store', signal: controller.signal });
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        data = normalizeData(await response.json());
      } finally { clearTimeout(timeout); }
      const cache = { data, checkedAt: Date.now(), stale: false };
      await browserAPI.storage.local.set({ [CACHE_KEY]: cache });
      await setTooltip(cache);
      await syncCustomIconIfConfigured();
      return { ok: true, ...cache };
    } catch (error) {
      const cached = await readCache();
      if (cached) {
        const cache = { ...cached, stale: true };
        await browserAPI.storage.local.set({ [CACHE_KEY]: cache });
        await setTooltip(cache, true);
        await syncCustomIconIfConfigured();
        return { ok: true, ...cache };
      }
      await setTooltip(null);
      await syncCustomIconIfConfigured();
      return { ok: false, error: error.message };
    }
  })().finally(() => { inFlight = null; });
  return inFlight;
}

async function initialize(force = false) {
  if (!await browserAPI.alarms.get(ALARM_NAME)) {
    await browserAPI.alarms.create(ALARM_NAME, { periodInMinutes: REFRESH_MINUTES });
  }
  const cached = await readCache();
  if (cached) await setTooltip(cached, cached.stale);
  await syncCustomIconIfConfigured();
  if (force || !cached || Date.now() - cached.checkedAt >= REFRESH_MINUTES * 60000) {
    await refreshPrimary();
  }
}

function reportError(error) { console.error('Movix :', error); }

browserAPI.runtime.onInstalled.addListener(() => { initialize(true).catch(reportError); });
browserAPI.runtime.onStartup.addListener(() => { initialize(true).catch(reportError); });
browserAPI.alarms.onAlarm.addListener(alarm => {
  if (alarm.name === ALARM_NAME) refreshPrimary().catch(reportError);
});

browserAPI.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (sender.id !== browserAPI.runtime.id) return;

  if (message?.type === 'refresh-primary') {
    refreshPrimary()
      .then(data => sendResponse(data))
      .catch(error => sendResponse({ ok: false, error: error.message }));
    return true;
  }

  if (message?.type === 'update-custom-icon') {
    updateCustomIconFromUrl(message.url, message.autoUpdate)
      .then(res => sendResponse(res))
      .catch(err => sendResponse({ ok: false, error: err.message }));
    return true;
  }

  if (message?.type === 'reset-custom-icon') {
    (async () => {
      await browserAPI.storage.local.remove([
        'movix_custom_icon_url',
        'movix_custom_icon_data',
        'movix_custom_icon_auto_update',
        'movix_custom_icon_updated_at'
      ]);
      await resetDefaultIcon();
      return { ok: true };
    })()
      .then(res => sendResponse(res))
      .catch(err => sendResponse({ ok: false, error: err.message }));
    return true;
  }
});

initialize().catch(reportError);
