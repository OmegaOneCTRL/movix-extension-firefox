/* Movix : lien primaire, adresses alternatives et gestion de l'icône personnalisée. */
const openBtn = document.getElementById('open-btn');
const urlChip = document.getElementById('url-chip');
const errorMsg = document.getElementById('error-msg');
const altLinks = document.getElementById('alt-links');
const cacheNote = document.getElementById('cache-note');
const statusBadge = document.getElementById('status-badge');
const dnsStatus = document.getElementById('dns-status');
const headerLogo = document.getElementById('header-logo');

const customIconUrl = document.getElementById('custom-icon-url');
const customIconAuto = document.getElementById('custom-icon-auto');
const saveIconBtn = document.getElementById('save-icon-btn');
const resetIconBtn = document.getElementById('reset-icon-btn');
const iconStatus = document.getElementById('icon-status');

let primaryUrl = null;

// Support multi-navigateurs (Firefox 'browser' ou Chrome 'chrome')
const browserAPI = globalThis.browser || globalThis.chrome;

function showMovixState(name) {
  ['loading', 'success', 'error'].forEach(state => {
    document.getElementById(`state-${state}`).classList.toggle('active', state === name);
  });
}

async function fetchPrimaryUrl() {
  showMovixState('loading');
  try {
    const response = await browserAPI.runtime.sendMessage({ type: 'refresh-primary' });
    if (!response?.ok) throw new Error(response?.error || 'Aucune adresse disponible.');
    const { data, checkedAt, stale } = response;
    primaryUrl = data.primary.url;
    urlChip.textContent = primaryUrl;
    urlChip.title = 'Cliquer pour copier : ' + primaryUrl;
    statusBadge.textContent = stale ? 'Dernier lien connu' : 'Lien primaire';
    cacheNote.textContent = `${stale ? 'Actualisation impossible. Dernière récupération' : 'Récupéré'} : ${new Date(checkedAt).toLocaleString('fr-FR')}`;
    altLinks.replaceChildren();
    data.active.filter(item => item.url !== primaryUrl).slice(0, 2).forEach(item => {
      const link = document.createElement('a');
      link.className = 'alt-chip';
      link.href = item.url;
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      link.title = item.url;
      link.textContent = item.label;
      altLinks.appendChild(link);
    });
    showMovixState('success');
  } catch (error) {
    errorMsg.textContent = 'Impossible de récupérer le lien primaire.\n' + error.message;
    showMovixState('error');
  }
}

async function loadCustomIconSettings() {
  try {
    const stored = await browserAPI.storage.local.get([
      'movix_custom_icon_url',
      'movix_custom_icon_data',
      'movix_custom_icon_auto_update',
      'movix_custom_icon_updated_at'
    ]);
    if (stored.movix_custom_icon_data) {
      headerLogo.src = stored.movix_custom_icon_data;
      if (customIconUrl) customIconUrl.value = stored.movix_custom_icon_url || '';
      if (customIconAuto) customIconAuto.checked = Boolean(stored.movix_custom_icon_auto_update);
      if (iconStatus && stored.movix_custom_icon_updated_at) {
        iconStatus.textContent = `✓ Icône du dépôt active (synchro : ${new Date(stored.movix_custom_icon_updated_at).toLocaleTimeString('fr-FR')})`;
      }
    }
  } catch (_) {}
}

urlChip.addEventListener('click', async () => {
  if (!primaryUrl) return;
  try {
    await navigator.clipboard.writeText(primaryUrl);
    urlChip.textContent = '✓ Copié !';
    setTimeout(() => { urlChip.textContent = primaryUrl; }, 1500);
  } catch (_) {
    cacheNote.textContent = 'Copie impossible. Le lien reste affiché ci-dessus.';
  }
});

openBtn.addEventListener('click', () => {
  if (primaryUrl) {
    browserAPI.tabs.create({ url: primaryUrl, active: true });
  }
});

document.getElementById('retry-btn').addEventListener('click', fetchPrimaryUrl);

document.getElementById('open-dns-settings').addEventListener('click', async () => {
  try {
    await navigator.clipboard.writeText('about:preferences#privacy');
    dnsStatus.textContent = '✓ « about:preferences#privacy » copié ! Ouvre un nouvel onglet, colle-le dans la barre d\'adresse et va dans « DNS via HTTPS ».';
  } catch (_) {
    dnsStatus.textContent = 'Ouvre un nouvel onglet, tape « about:preferences#privacy » et va dans « DNS via HTTPS ».';
  }
});

document.getElementById('copy-doh').addEventListener('click', async () => {
  try {
    await navigator.clipboard.writeText('https://cloudflare-dns.com/dns-query');
    dnsStatus.textContent = '✓ Adresse DoH copiée ! Tu peux la coller dans Firefox en choisissant « Fournisseur personnalisé ».';
  } catch (_) {
    dnsStatus.textContent = 'Sélectionne et copie l’adresse affichée ci-dessus.';
  }
});

/* ── Événements de mise à jour de l'icône ────────────────────────── */
saveIconBtn.addEventListener('click', async () => {
  const url = customIconUrl.value.trim();
  if (!url) {
    iconStatus.textContent = '⚠️ Veuillez entrer une URL valide pointant vers votre image.';
    return;
  }
  if (!/^https?:\/\//i.test(url) && !url.startsWith('data:image/')) {
    iconStatus.textContent = '⚠️ L’adresse doit commencer par https:// ou http://';
    return;
  }

  iconStatus.textContent = '⏳ Téléchargement et application de l’icône depuis votre dépôt…';
  saveIconBtn.disabled = true;

  try {
    const res = await browserAPI.runtime.sendMessage({
      type: 'update-custom-icon',
      url,
      autoUpdate: customIconAuto.checked
    });
    if (!res?.ok) throw new Error(res?.error || 'Échec du téléchargement.');

    headerLogo.src = res.dataUrl;
    iconStatus.textContent = '✓ Icône mise à jour avec succès depuis votre dépôt !';
  } catch (err) {
    iconStatus.textContent = '❌ ' + err.message;
  } finally {
    saveIconBtn.disabled = false;
  }
});

resetIconBtn.addEventListener('click', async () => {
  try {
    await browserAPI.runtime.sendMessage({ type: 'reset-custom-icon' });
    headerLogo.src = 'icons/icon48.png';
    customIconUrl.value = '';
    iconStatus.textContent = '✓ Icône officielle par défaut rétablie.';
  } catch (err) {
    iconStatus.textContent = '❌ Erreur lors de la réinitialisation : ' + err.message;
  }
});

// Initialisations
loadCustomIconSettings();
fetchPrimaryUrl();
