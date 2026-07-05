import { normalizeGlucose } from './records.mjs';
import { deleteRecord, listStore, openDatabase, putRecord } from './storage.mjs';
import {
  createSessionGate,
  mutationFeedback,
  recentDates,
  renderFilledCellDetail,
  renderGrid,
  slotLabel,
} from './ui.mjs';

const grid = document.querySelector('#grid');
const glucoseDialog = document.querySelector('#glucose-dialog');
const glucoseForm = document.querySelector('#glucose-form');
const glucoseTitle = document.querySelector('#glucose-title');
const glucoseError = document.querySelector('#glucose-error');
const detailSheet = document.querySelector('#detail-sheet');
const detailContent = document.querySelector('#detail-content');
const detailError = document.querySelector('#detail-error');
const announcer = document.querySelector('#announcer');
const sessionGate = createSessionGate();

let database;
let readings = [];
let meals = [];
let settings = [];
let selectedReading = null;

function announce(message) {
  announcer.textContent = '';
  requestAnimationFrame(() => { announcer.textContent = message; });
}

function localDateTime(date) {
  const now = new Date();
  const hours = String(now.getHours()).padStart(2, '0');
  const minutes = String(now.getMinutes()).padStart(2, '0');
  return `${date}T${hours}:${minutes}`;
}

function configuredRanges() {
  const record = settings.find((item) => item.key === 'ranges');
  return record?.value ?? record?.ranges ?? {};
}

function paintGrid() {
  grid.innerHTML = renderGrid(recentDates(30), readings, configuredRanges());
  grid.removeAttribute('aria-busy');
}

async function loadRecords() {
  [readings, meals, settings] = await Promise.all([
    listStore(database, 'glucose'),
    listStore(database, 'meals'),
    listStore(database, 'settings'),
  ]);
  paintGrid();
}

function openEditor(reading = null, cell = null) {
  sessionGate.begin();
  glucoseForm.reset();
  glucoseError.textContent = '';
  glucoseForm.querySelector('[type="submit"]').disabled = false;
  const date = reading?.date ?? cell?.dataset.date;
  const slot = reading?.slot ?? cell?.dataset.slot;
  glucoseTitle.textContent = reading ? '编辑记录' : `记录${slotLabel(slot)}`;
  glucoseForm.elements.date.value = date;
  glucoseForm.elements.slot.value = slot;
  glucoseForm.elements.id.value = reading?.id ?? '';
  glucoseForm.elements.value.value = reading?.value ?? '';
  glucoseForm.elements.measuredAt.value = reading?.measuredAt
    ?? localDateTime(date);
  glucoseForm.elements.note.value = reading?.note ?? '';
  glucoseDialog.showModal();
}

glucoseDialog.addEventListener('close', () => {
  sessionGate.begin();
  glucoseError.textContent = '';
});

grid.addEventListener('click', (event) => {
  const cell = event.target.closest('.glucose-cell');
  if (!cell) return;
  const reading = readings.find((item) => item.id === cell.dataset.id);
  if (!reading) {
    openEditor(null, cell);
    return;
  }
  selectedReading = reading;
  detailError.textContent = '';
  detailContent.innerHTML = renderFilledCellDetail(reading);
  detailSheet.showModal();
});

glucoseForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  const session = sessionGate.capture();
  glucoseError.textContent = '';
  const submitButton = glucoseForm.querySelector('[type="submit"]');
  submitButton.disabled = true;
  try {
    const input = Object.fromEntries(new FormData(glucoseForm));
    if (!input.id) delete input.id;
    const normalized = normalizeGlucose(input);
    await putRecord(database, 'glucose', normalized, 'dateSlot', [normalized.date, normalized.slot]);
    announce(mutationFeedback('save', 'success'));
  } catch (error) {
    if (sessionGate.isCurrent(session)) {
      glucoseError.textContent = mutationFeedback('save', 'mutation-error', error?.message);
      submitButton.disabled = false;
    }
    return;
  }

  if (sessionGate.isCurrent(session)) glucoseDialog.close();
  try {
    await loadRecords();
  } catch {
    announce(mutationFeedback('save', 'refresh-error'));
  }
});

detailSheet.addEventListener('click', async (event) => {
  const action = event.target.closest('[data-action]')?.dataset.action;
  if (!action || !selectedReading) return;
  if (action === 'edit') {
    const reading = selectedReading;
    detailSheet.close();
    openEditor(reading);
    return;
  }
  if (action === 'delete' && confirm('确定删除这条血糖记录吗？')) {
    const deleteButton = event.target.closest('button');
    const reading = selectedReading;
    detailError.textContent = '';
    deleteButton.disabled = true;
    try {
      await deleteRecord(database, 'glucose', reading.id);
      announce(mutationFeedback('delete', 'success'));
    } catch (error) {
      const message = mutationFeedback('delete', 'mutation-error', error?.message);
      announce(message);
      if (detailSheet.open && selectedReading?.id === reading.id) {
        detailError.textContent = message;
        deleteButton.disabled = false;
      }
      return;
    }

    if (detailSheet.open && selectedReading?.id === reading.id) {
      detailSheet.close();
      selectedReading = null;
    }
    try {
      await loadRecords();
    } catch {
      announce(mutationFeedback('delete', 'refresh-error'));
    }
  }
});

document.addEventListener('click', (event) => {
  const dialogId = event.target.closest('[data-close]')?.dataset.close;
  if (dialogId) document.getElementById(dialogId)?.close();
});

async function start() {
  try {
    database = await openDatabase();
    await loadRecords();
  } catch (error) {
    grid.removeAttribute('aria-busy');
    grid.innerHTML = '<p class="empty-state">记录加载失败，请刷新后重试。</p>';
    announce(`加载失败：${error?.message || '请稍后重试'}`);
  }
}

start();
