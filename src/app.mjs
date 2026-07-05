import { normalizeGlucose } from './records.mjs';
import { deleteRecord, listStore, openDatabase, putRecord } from './storage.mjs';
import { recentDates, renderFilledCellDetail, renderGrid, slotLabel } from './ui.mjs';

const grid = document.querySelector('#grid');
const glucoseDialog = document.querySelector('#glucose-dialog');
const glucoseForm = document.querySelector('#glucose-form');
const glucoseTitle = document.querySelector('#glucose-title');
const glucoseError = document.querySelector('#glucose-error');
const detailSheet = document.querySelector('#detail-sheet');
const detailContent = document.querySelector('#detail-content');
const announcer = document.querySelector('#announcer');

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
  glucoseForm.reset();
  glucoseError.textContent = '';
  glucoseTitle.textContent = reading ? '编辑记录' : `记录${slotLabel(cell.dataset.slot)}`;
  glucoseForm.elements.date.value = reading?.date ?? cell.dataset.date;
  glucoseForm.elements.slot.value = reading?.slot ?? cell.dataset.slot;
  glucoseForm.elements.id.value = reading?.id ?? '';
  glucoseForm.elements.value.value = reading?.value ?? '';
  glucoseForm.elements.measuredAt.value = reading?.measuredAt
    ?? localDateTime(cell.dataset.date);
  glucoseForm.elements.note.value = reading?.note ?? '';
  glucoseDialog.showModal();
}

grid.addEventListener('click', (event) => {
  const cell = event.target.closest('.glucose-cell');
  if (!cell) return;
  const reading = readings.find((item) => item.id === cell.dataset.id);
  if (!reading) {
    openEditor(null, cell);
    return;
  }
  selectedReading = reading;
  detailContent.innerHTML = renderFilledCellDetail(reading);
  detailSheet.showModal();
});

glucoseForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  glucoseError.textContent = '';
  const submitButton = glucoseForm.querySelector('[type="submit"]');
  submitButton.disabled = true;
  try {
    const input = Object.fromEntries(new FormData(glucoseForm));
    if (!input.id) delete input.id;
    const normalized = normalizeGlucose(input);
    await putRecord(database, 'glucose', normalized, 'dateSlot', [normalized.date, normalized.slot]);
    await loadRecords();
    glucoseDialog.close();
    announce('已保存');
  } catch (error) {
    glucoseError.textContent = `保存失败：${error?.message || '请稍后重试'}`;
  } finally {
    submitButton.disabled = false;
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
    deleteButton.disabled = true;
    try {
      await deleteRecord(database, 'glucose', selectedReading.id);
      await loadRecords();
      detailSheet.close();
      selectedReading = null;
      announce('已删除');
    } catch (error) {
      announce(`删除失败：${error?.message || '请稍后重试'}`);
      deleteButton.disabled = false;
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
