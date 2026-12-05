import { CONFIG, FIELD_LABELS, PAYMENT_METHODS, STATUS_COLORS, STATUS_ORDER } from './config.js';
import { signIn, isConfigured } from './auth.js';
import {
  getAllItems,
  appendItem,
  hideItem,
  updateStatus,
  updateSale,
  updateItemCells,
  appendWash,
  getNextId,
} from './sheets.js';
import {
  formatDateShort,
  formatDateDisplay,
  formatEuro,
  formatRevenue,
  getNextStatus,
  isVisibleInApp,
  filterByStatus,
  countByStatus,
  sortById,
  escapeHtml,
  euroToInputValue,
  germanDateToIso,
  isoToGermanDate,
  isoToGermanDateTime,
  nowIsoDateTime,
  toGermanDecimal,
  todayIso,
  todayGerman,
} from './utils.js';

const state = {
  items: [],
  selectedId: null,
  pendingStatus: null,
  statusFilter: '',
  searchQuery: '',
  detailsReturnTo: 'inventory',
};

const els = {
  authScreen: document.getElementById('auth-screen'),
  btnSignIn: document.getElementById('btn-sign-in'),
  authError: document.getElementById('auth-error'),
  loading: document.getElementById('loading'),
  toast: document.getElementById('toast'),
  screenInventory: document.getElementById('screen-inventory'),
  screenDetails: document.getElementById('screen-details'),
  inventoryList: document.getElementById('inventory-list'),
  inventoryEmpty: document.getElementById('inventory-empty'),
  statusFilters: document.getElementById('status-filters'),
  btnAdd: document.getElementById('btn-add'),
  btnWash: document.getElementById('btn-wash'),
  btnSearch: document.getElementById('btn-search'),
  screenSearch: document.getElementById('screen-search'),
  btnSearchBack: document.getElementById('btn-search-back'),
  searchInput: document.getElementById('search-input'),
  searchList: document.getElementById('search-list'),
  searchEmpty: document.getElementById('search-empty'),
  btnBack: document.getElementById('btn-back'),
  detailsTitle: document.getElementById('details-title'),
  detailsFields: document.getElementById('details-fields'),
  btnEdit: document.getElementById('btn-edit'),
  modalEdit: document.getElementById('modal-edit'),
  formEdit: document.getElementById('form-edit'),
  editSaleFields: document.getElementById('edit-sale-fields'),
  btnHide: document.getElementById('btn-hide'),
  btnHideConfirm: document.getElementById('btn-hide-confirm'),
  modalHide: document.getElementById('modal-hide'),
  modalHideText: document.getElementById('modal-hide-text'),
  detailsFooter: document.getElementById('details-footer'),
  btnNextStatus: document.getElementById('btn-next-status'),
  modalAdd: document.getElementById('modal-add'),
  formAdd: document.getElementById('form-add'),
  modalSell: document.getElementById('modal-sell'),
  formSell: document.getElementById('form-sell'),
  modalWash: document.getElementById('modal-wash'),
  formWash: document.getElementById('form-wash'),
};

let toastTimer = null;

function show(el) {
  el.classList.remove('hidden');
}

function hide(el) {
  el.classList.add('hidden');
}

function setLoading(active) {
  els.loading.classList.toggle('hidden', !active);
}

function showToast(message) {
  els.toast.textContent = message;
  show(els.toast);
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => hide(els.toast), 3200);
}

function showAuthError(message) {
  els.authError.textContent = message;
  show(els.authError);
}

function getSelectedItem() {
  return state.items.find((item) => String(item.id) === String(state.selectedId)) || null;
}

function getVisibleItems() {
  const visible = state.items.filter(isVisibleInApp);
  return sortById(filterByStatus(visible, state.statusFilter));
}

function showScreen(name) {
  hide(els.authScreen);
  hide(els.screenInventory);
  hide(els.screenSearch);
  hide(els.screenDetails);

  if (name === 'auth') show(els.authScreen);
  if (name === 'inventory') show(els.screenInventory);
  if (name === 'search') show(els.screenSearch);
  if (name === 'details') show(els.screenDetails);
}

function isScreenActive(screen) {
  return !screen.classList.contains('hidden');
}

function statusBadgeHtml(status) {
  const safeStatus = escapeHtml(status || '—');
  const className = `status-badge status-${String(status || '').toLowerCase()}`;
  return `<span class="${className}">${safeStatus}</span>`;
}

function statusLabel(status) {
  return status.charAt(0).toUpperCase() + status.slice(1);
}

function syncStatusFilters() {
  const counts = countByStatus(state.items.filter(isVisibleInApp));
  els.statusFilters.querySelectorAll('.status-chip').forEach((button) => {
    const selected = button.dataset.status === state.statusFilter;
    button.classList.toggle('is-selected', selected);
    button.setAttribute('aria-checked', selected ? 'true' : 'false');
    const countEl = button.querySelector('.status-chip-count');
    if (countEl) countEl.textContent = String(counts[button.dataset.status] || 0);
  });
}

function buildStatusFilters() {
  const options = [
    { status: '', label: 'Alle' },
    ...STATUS_ORDER.map((status) => ({ status, label: statusLabel(status) })),
  ];

  options.forEach(({ status, label }) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = status ? `status-chip status-${status}` : 'status-chip is-all';
    button.dataset.status = status;
    button.setAttribute('role', 'radio');
    if (status) {
      const dot = document.createElement('span');
      dot.className = 'status-chip-dot';
      dot.setAttribute('aria-hidden', 'true');
      button.append(dot);
    }
    const name = document.createElement('span');
    name.textContent = label;
    button.append(name);
    if (status) {
      const count = document.createElement('span');
      count.className = 'status-chip-count';
      count.textContent = '0';
      button.append(count);
    }
    button.addEventListener('click', () => {
      state.statusFilter = status;
      syncStatusFilters();
      renderInventory();
    });
    els.statusFilters.appendChild(button);
  });

  syncStatusFilters();
}

function renderInventory() {
  syncStatusFilters();
  const items = getVisibleItems();
  const hasItems = state.items.some(isVisibleInApp);
  els.inventoryList.innerHTML = '';

  if (!items.length) {
    els.inventoryEmpty.textContent = hasItems
      ? 'Keine Einträge mit diesem Status.'
      : 'Noch keine Einträge.';
    show(els.inventoryEmpty);
    return;
  }

  hide(els.inventoryEmpty);

  items.forEach((item) => {
    els.inventoryList.appendChild(createItemRow(item, () => openDetails(item.id, 'inventory')));
  });
}

function createItemRow(item, onClick, { onCopy } = {}) {
  const li = document.createElement('li');
  li.className = onCopy ? 'inventory-item inventory-item-search' : 'inventory-item';
  li.dataset.id = item.id;
  const leading = onCopy
    ? '<button type="button" class="item-copy" aria-label="Als neue Trage anlegen">+</button>'
    : `
      <span class="item-index">#${escapeHtml(item.id)}</span>
      <span class="item-date">${escapeHtml(formatDateShort(item.kaufdatum))}</span>
    `;
  const salePrices = item.status === 'verkauft'
    ? `
      <span class="item-price item-price-sell">${escapeHtml(formatEuro(item.verkaufpreis))}</span>
      <span class="item-price item-price-revenue">${escapeHtml(formatRevenue(item.kaufpreis, item.verkaufpreis))}</span>
    `
    : '';
  li.innerHTML = `
    ${leading}
    <span class="item-name">${escapeHtml(item.name || '')}</span>
    <span class="item-prices">
      <span class="item-price item-price-buy">${escapeHtml(formatEuro(item.kaufpreis))}</span>
      ${salePrices}
    </span>
    ${statusBadgeHtml(item.status)}
  `;
  li.addEventListener('click', onClick);
  if (onCopy) {
    li.querySelector('.item-copy').addEventListener('click', (event) => {
      event.stopPropagation();
      onCopy();
    });
  }
  return li;
}

function normalizeSearch(text) {
  return String(text || '').trim().toLocaleLowerCase('de');
}

function renderSearch() {
  const query = normalizeSearch(state.searchQuery);
  els.searchList.innerHTML = '';

  if (!query) {
    hide(els.searchEmpty);
    return;
  }

  const matches = sortById(
    state.items.filter((item) => normalizeSearch(item.name).includes(query))
  );

  if (!matches.length) {
    show(els.searchEmpty);
    return;
  }

  hide(els.searchEmpty);
  matches.forEach((item) => {
    els.searchList.appendChild(createItemRow(item, () => openDetails(item.id, 'search'), {
      onCopy: () => openAddModal(item.name || ''),
    }));
  });
}

function openSearch() {
  state.searchQuery = '';
  els.searchInput.value = '';
  renderSearch();
  showScreen('search');
  // Focus during the tap so the mobile keyboard opens with the screen.
  els.searchInput.focus();
}

function handleSearchInput() {
  state.searchQuery = els.searchInput.value;
  renderSearch();
}

function renderField(label, value, options = {}) {
  const { html = false, colored = false } = options;
  const display = html ? value : escapeHtml(value);
  const style = colored && value ? ` style="color:${STATUS_COLORS[value] || 'inherit'};"` : '';
  return `
    <div>
      <dt>${escapeHtml(label)}</dt>
      <dd${style}>${display}</dd>
    </div>
  `;
}

function renderDetails() {
  const item = getSelectedItem();
  if (!item) return;

  els.detailsTitle.textContent = `#${item.id} ${item.name || ''}`.trim();
  const fields = [
    renderField(FIELD_LABELS.id, item.id),
    renderField(FIELD_LABELS.name, item.name),
    renderField(FIELD_LABELS.kaufdatum, formatDateDisplay(item.kaufdatum)),
    renderField(FIELD_LABELS.kaufplatform, item.kaufplatform || '—'),
    renderField(FIELD_LABELS.kaufpreis, formatEuro(item.kaufpreis)),
    renderField(FIELD_LABELS.kaufzahlungsart, item.kaufzahlungsart || '—'),
    renderField(FIELD_LABELS.status, item.status || '—', {
      html: statusBadgeHtml(item.status),
      colored: false,
    }),
  ];

  if (item.status === 'verkauft') {
    fields.push(
      renderField(FIELD_LABELS.verkaufdatum, formatDateDisplay(item.verkaufdatum)),
      renderField(FIELD_LABELS.verkaufpreis, formatEuro(item.verkaufpreis)),
      renderField(FIELD_LABELS.verkaufplatform, item.verkaufplatform || '—'),
      renderField(FIELD_LABELS.verkaufzahlungsart, item.verkaufzahlungsart || '—')
    );
  }

  els.detailsFields.innerHTML = fields.join('');
  els.btnHide.classList.toggle('hidden', !isVisibleInApp(item));

  const nextStatus = getNextStatus(item.status);
  STATUS_ORDER.forEach((status) => els.btnNextStatus.classList.remove(`status-${status}`));
  if (nextStatus) {
    els.btnNextStatus.textContent = `→ ${nextStatus}`;
    els.btnNextStatus.classList.add(`status-${nextStatus}`);
    show(els.btnNextStatus);
    show(els.detailsFooter);
  } else {
    hide(els.btnNextStatus);
    hide(els.detailsFooter);
  }
}

function openDetails(id, returnTo) {
  state.selectedId = id;
  state.detailsReturnTo = returnTo;
  els.searchInput.blur();
  renderDetails();
  showScreen('details');
}

function closeDetails() {
  state.selectedId = null;
  if (state.detailsReturnTo === 'search') {
    renderSearch();
    showScreen('search');
  } else {
    showScreen('inventory');
  }
}

function openModal(modal) {
  show(modal);
}

function openAddModal(name = '') {
  resetAddForm();
  els.formAdd.elements.name.value = name;
  openModal(els.modalAdd);
  // Focus during the tap so the mobile keyboard opens with the dialog.
  els.formAdd.elements.name.focus();
}

function openWashModal() {
  els.formWash.reset();
  els.formWash.elements.date.value = nowIsoDateTime();
  openModal(els.modalWash);
}

function closeModal(modal) {
  hide(modal);
}

function resetAddForm() {
  els.formAdd.reset();
  els.formAdd.elements.kaufdatum.value = todayIso();
  els.formAdd.elements.kaufplatform.value = 'Kleinanzeigen';
}

function fillPaymentSelect(select) {
  PAYMENT_METHODS.forEach((method) => {
    const option = document.createElement('option');
    option.value = method;
    option.textContent = method;
    select.appendChild(option);
  });
}

function fillPaymentMethods() {
  fillPaymentSelect(els.formAdd.elements.kaufzahlungsart);
  fillPaymentSelect(els.formSell.elements.verkaufzahlungsart);
  fillPaymentSelect(els.formEdit.elements.kaufzahlungsart);
  fillPaymentSelect(els.formEdit.elements.verkaufzahlungsart);
}

function resetSellForm() {
  els.formSell.reset();
  els.formSell.elements.verkaufdatum.value = todayIso();
  els.formSell.elements.verkaufplatform.value = 'Kleinanzeigen';
}

async function refreshItems() {
  state.items = await getAllItems();
  renderInventory();
  if (isScreenActive(els.screenSearch)) {
    renderSearch();
  }
  if (state.selectedId) {
    renderDetails();
  }
}

async function withLoading(task) {
  setLoading(true);
  try {
    await task();
  } finally {
    setLoading(false);
  }
}

async function bootstrap() {
  if (!isConfigured()) {
    showScreen('auth');
    showAuthError(
      'Bitte CLIENT_ID und SPREADSHEET_ID in js/config.js eintragen (oder per localStorage setzen).'
    );
    return;
  }

  showScreen('auth');
  setLoading(true);
  try {
    await signIn(false);
    await refreshItems();
    showScreen('inventory');
  } catch {
    showScreen('auth');
  } finally {
    setLoading(false);
  }
}

async function handleSignIn() {
  hide(els.authError);
  setLoading(true);
  try {
    await signIn(true);
    await refreshItems();
    showScreen('inventory');
  } catch (error) {
    showAuthError(error.message || 'Anmeldung fehlgeschlagen.');
    showScreen('auth');
  } finally {
    setLoading(false);
  }
}

async function handleAddItem(event) {
  event.preventDefault();
  const formData = new FormData(els.formAdd);
  const name = String(formData.get('name') || '').trim();
  const kaufpreis = toGermanDecimal(formData.get('kaufpreis'));
  const kaufplatform = String(formData.get('kaufplatform') || '').trim();
  const kaufdatum = isoToGermanDate(String(formData.get('kaufdatum') || ''));
  const kaufzahlungsart = String(formData.get('kaufzahlungsart') || '').trim();

  if (!name || !kaufpreis || !kaufplatform || !kaufdatum || !PAYMENT_METHODS.includes(kaufzahlungsart)) {
    showToast('Bitte alle Felder ausfüllen.');
    return;
  }

  await withLoading(async () => {
    const nextId = getNextId(state.items);
    const item = {
      id: nextId,
      name,
      kaufdatum,
      kaufplatform,
      kaufpreis,
      kaufzahlungsart,
      status: 'gekauft',
      verkaufdatum: '',
      verkaufpreis: '',
      verkaufplatform: '',
      verkaufzahlungsart: '',
      showapp: 'x',
    };

    await appendItem(item);
    closeModal(els.modalAdd);
    resetAddForm();
    await refreshItems();
    showToast('Artikel gespeichert.');
  });
}

async function handleAddWash(event) {
  event.preventDefault();
  const date = isoToGermanDateTime(String(new FormData(els.formWash).get('date') || ''));

  if (!date) {
    showToast('Bitte Datum ausfüllen.');
    return;
  }

  await withLoading(async () => {
    await appendWash(date);
    closeModal(els.modalWash);
    showToast('Waschgang gespeichert.');
  });
}

function setSelectValue(select, value) {
  select.querySelectorAll('option[data-extra]').forEach((option) => option.remove());
  const known = [...select.options].some((option) => option.value === value);
  if (value && !known) {
    // Keep values from the sheet that are not in the predefined list.
    const option = document.createElement('option');
    option.value = value;
    option.textContent = value;
    option.dataset.extra = '';
    select.appendChild(option);
  }
  select.value = value;
}

function openEditModal() {
  const item = getSelectedItem();
  if (!item) return;

  const { elements } = els.formEdit;
  els.formEdit.reset();
  elements.name.value = item.name || '';
  elements.kaufpreis.value = euroToInputValue(item.kaufpreis);
  setSelectValue(elements.kaufplatform, item.kaufplatform || '');
  elements.kaufdatum.value = germanDateToIso(item.kaufdatum);
  setSelectValue(elements.kaufzahlungsart, item.kaufzahlungsart || '');

  const sold = item.status === 'verkauft';
  els.editSaleFields.disabled = !sold;
  els.editSaleFields.classList.toggle('hidden', !sold);
  if (sold) {
    elements.verkaufdatum.value = germanDateToIso(item.verkaufdatum);
    elements.verkaufpreis.value = euroToInputValue(item.verkaufpreis);
    setSelectValue(elements.verkaufplatform, item.verkaufplatform || '');
    setSelectValue(elements.verkaufzahlungsart, item.verkaufzahlungsart || '');
  }

  openModal(els.modalEdit);
}

async function handleEditItem(event) {
  event.preventDefault();
  const item = getSelectedItem();
  if (!item) return;

  const formData = new FormData(els.formEdit);
  const text = (key) => String(formData.get(key) || '').trim();
  const updates = {
    name: text('name'),
    kaufdatum: isoToGermanDate(text('kaufdatum')),
    kaufplatform: text('kaufplatform'),
    kaufpreis: toGermanDecimal(formData.get('kaufpreis')),
    kaufzahlungsart: text('kaufzahlungsart'),
  };

  if (!els.editSaleFields.disabled) {
    Object.assign(updates, {
      verkaufdatum: isoToGermanDate(text('verkaufdatum')),
      verkaufpreis: toGermanDecimal(formData.get('verkaufpreis')),
      verkaufplatform: text('verkaufplatform'),
      verkaufzahlungsart: text('verkaufzahlungsart'),
    });
  }

  if (Object.values(updates).some((value) => !value)) {
    showToast('Bitte alle Felder ausfüllen.');
    return;
  }

  await withLoading(async () => {
    await updateItemCells(item._row, updates);
    closeModal(els.modalEdit);
    await refreshItems();
    showToast('Änderungen gespeichert.');
  });
}

function handleHideItem() {
  const item = getSelectedItem();
  if (!item) return;

  const name = item.name || 'Dieser Artikel';
  els.modalHideText.textContent = `„${name}“ wird in der App nicht mehr angezeigt.`;
  openModal(els.modalHide);
}

async function confirmHideItem() {
  const item = getSelectedItem();
  if (!item) return;

  await withLoading(async () => {
    await hideItem(item._row);
    closeModal(els.modalHide);
    await refreshItems();
    state.selectedId = null;
    showScreen('inventory');
    showToast('Artikel ausgeblendet.');
  });
}

async function handleNextStatus() {
  const item = getSelectedItem();
  if (!item) return;

  const nextStatus = getNextStatus(item.status);
  if (!nextStatus) return;

  if (nextStatus === 'verkauft') {
    state.pendingStatus = 'verkauft';
    resetSellForm();
    openModal(els.modalSell);
    return;
  }

  await withLoading(async () => {
    await updateStatus(item._row, nextStatus);
    item.status = nextStatus;
    await refreshItems();
  });
}

async function handleSellItem(event) {
  event.preventDefault();
  const item = getSelectedItem();
  if (!item) return;

  const formData = new FormData(els.formSell);
  const verkaufdatum = isoToGermanDate(String(formData.get('verkaufdatum') || ''));
  const verkaufpreis = toGermanDecimal(formData.get('verkaufpreis'));
  const verkaufplatform = String(formData.get('verkaufplatform') || '').trim();
  const verkaufzahlungsart = String(formData.get('verkaufzahlungsart') || '').trim();

  if (!verkaufdatum || !verkaufpreis || !verkaufplatform || !PAYMENT_METHODS.includes(verkaufzahlungsart)) {
    showToast('Bitte alle Verkaufsfelder ausfüllen.');
    return;
  }

  await withLoading(async () => {
    await updateSale(item._row, { verkaufdatum, verkaufpreis, verkaufplatform, verkaufzahlungsart });
    closeModal(els.modalSell);
    state.pendingStatus = null;
    await refreshItems();
  });
}

function bindEvents() {
  els.btnSignIn.addEventListener('click', handleSignIn);

  els.btnAdd.addEventListener('click', () => openAddModal());
  els.btnWash.addEventListener('click', openWashModal);
  els.btnSearch.addEventListener('click', openSearch);
  els.btnSearchBack.addEventListener('click', () => {
    els.searchInput.blur();
    showScreen('inventory');
  });
  els.searchInput.addEventListener('input', handleSearchInput);

  els.btnBack.addEventListener('click', closeDetails);

  els.btnEdit.addEventListener('click', openEditModal);
  els.formEdit.addEventListener('submit', handleEditItem);
  els.btnHide.addEventListener('click', handleHideItem);
  els.btnHideConfirm.addEventListener('click', confirmHideItem);
  els.btnNextStatus.addEventListener('click', handleNextStatus);

  els.formAdd.addEventListener('submit', handleAddItem);
  els.formSell.addEventListener('submit', handleSellItem);
  els.formWash.addEventListener('submit', handleAddWash);

  document.querySelectorAll('.modal-form').forEach((form) => {
    // `invalid` does not bubble, so listen in the capture phase.
    form.addEventListener('invalid', () => showToast('Bitte alle Felder ausfüllen.'), true);
  });

  document.querySelectorAll('[data-close]').forEach((element) => {
    element.addEventListener('click', () => {
      const modalId = element.dataset.close;
      const modal = document.getElementById(modalId);
      if (modal) {
        closeModal(modal);
        if (modalId === 'modal-sell') {
          state.pendingStatus = null;
        }
      }
    });
  });
}

function registerServiceWorker() {
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('./sw.js').catch(() => {});
  }
}

bindEvents();
buildStatusFilters();
fillPaymentMethods();
resetAddForm();
resetSellForm();
registerServiceWorker();
bootstrap();

export { CONFIG, todayGerman };
