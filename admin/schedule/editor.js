const login = document.querySelector('#login');
const setup = document.querySelector('#setup');
const editor = document.querySelector('#editor');
const rows = document.querySelector('#rows');
const status = document.querySelector('#status');
const add = document.querySelector('#add');
const fields = ['day', 'start', 'end', 'subject', 'grade', 'name'];
const monicaOrigin = 'https://admin.hawhy.net';
const embedded = window.parent !== window && new URLSearchParams(location.search).get('monica') === '1';
let token;

function getMonicaToken() {
  return new Promise((resolve, reject) => {
    const id = crypto.randomUUID();
    const timeout = setTimeout(() => {
      window.removeEventListener('message', receive);
      reject(new Error('모니카 원장 계정 로그인을 확인해 주세요.'));
    }, 8000);

    function receive(event) {
      if (event.origin !== monicaOrigin || event.source !== window.parent ||
          event.data?.type !== 'monica-schedule-session' || event.data.id !== id) return;
      clearTimeout(timeout);
      window.removeEventListener('message', receive);
      if (typeof event.data.token === 'string' && event.data.token) resolve(event.data.token);
      else reject(new Error('모니카 원장 계정 로그인을 확인해 주세요.'));
    }

    window.addEventListener('message', receive);
    window.parent.postMessage({ type: 'monica-schedule-session-request', id }, monicaOrigin);
  });
}
let version;
let dirty = false;
const draftKey = 'hawhy.schedule.draft';
const draftStatus = document.querySelector('#draft-status');
const publishedMonth = document.querySelector('#published-month');
const newMonth = document.querySelector('#new-month');
let month;
let availableMonths = [];
let draftSaved = false;

const monthLabel = value => `${value.slice(0, 4)}년 ${Number(value.slice(5))}월`;
const editQuery = value => value ? '?edit&month=' + encodeURIComponent(value) : '?edit';

function readDraft() {
  try {
    const data = JSON.parse(localStorage.getItem(draftKey));
    if (data && typeof data.title === 'string' && Array.isArray(data.rows) &&
        data.rows.length <= 150 && data.rows.every(row => row && typeof row === 'object') &&
        (data.version === null || typeof data.version === 'string')) return data;
  } catch {
    draftStatus.textContent = '이 브라우저에서 임시저장한 내용을 읽을 수 없습니다.';
  }
  return null;
}

function editorData() {
  const classes = [...rows.children].map(row => {
    const values = Object.fromEntries(fields.map(field => [field, row.querySelector(`[name="${field}"]`).value]));
    return { ...values, day: Number(values.day), teacher: row.dataset.teacher || '' };
  });
  return { rows: classes, title: editor.elements.scheduleTitle.value, version, month };
}

function saveDraft() {
  dirty = true;
  try {
    localStorage.setItem(draftKey, JSON.stringify(editorData()));
    draftSaved = true;
    draftStatus.textContent = '이 브라우저에 임시저장했습니다.';
  } catch {
    draftSaved = false;
    draftStatus.textContent = '임시저장할 수 없습니다. 편집 화면을 열어 두세요.';
  }
}

function clearDraft() {
  draftSaved = false;
  try {
    localStorage.removeItem(draftKey);
    draftStatus.textContent = '';
  } catch {
    draftStatus.textContent = '브라우저에 저장된 초안을 지울 수 없습니다.';
  }
}

function report(message, error = false) {
  status.toggleAttribute('data-error', error);
  status.textContent = message;
}

async function request(method, body, query = '') {
  const headers = {};
  if (body) headers['Content-Type'] = 'application/json';
  const accessToken = embedded ? await getMonicaToken() : token;
  if (accessToken) headers.Authorization = 'Bearer ' + accessToken;
  const response = await fetch('/api/schedule' + query, {
    method, headers, body: body ? JSON.stringify(body) : undefined, cache: 'no-store'
  });
  const data = await response.json();
  if (!response.ok) {
    if (!embedded && response.status === 401 && token) {
      token = undefined;
      login.hidden = false;
      login.elements.password.focus();
    }
    throw new Error(data.error);
  }
  return data;
}

function addRow(values) {
  const fragment = document.querySelector('#row-template').content.cloneNode(true);
  const row = fragment.querySelector('fieldset');
  if (values) {
    row.dataset.teacher = values.teacher ?? '';
    for (const field of fields) row.querySelector(`[name="${field}"]`).value = values[field] ?? '';
  }
  row.querySelector('.remove').addEventListener('click', () => {
    const next = row.nextElementSibling || row.previousElementSibling;
    row.remove();
    saveDraft();
    (next?.querySelector('select') || add).focus();
  });
  rows.append(fragment);
  if (!values) row.querySelector('select').focus();
}

function show(data) {
  version = data.version;
  month = data.month;
  availableMonths = data.availableMonths ?? availableMonths;
  publishedMonth.replaceChildren(new Option('공개 전', ''), ...availableMonths.map(value => new Option(monthLabel(value), value)));
  publishedMonth.value = availableMonths.includes(month) ? month : '';
  document.querySelector('#editing-month').textContent = monthLabel(month) + ' 시간표 편집 중';
  editor.elements.scheduleTitle.value = data.title ?? '';
  rows.replaceChildren();
  data.rows.forEach(addRow);
  dirty = false;
  editor.hidden = false;
}

function restoreEditor(published) {
  const draft = readDraft();
  show(draft ? { ...published, ...draft, month: draft.month ?? published.month } : published);
  if (draft) {
    dirty = true;
    draftSaved = true;
    draftStatus.textContent = draft.version === published.version
      ? '임시저장한 초안을 불러왔습니다.'
      : '초안을 불러왔습니다. 다른 공개본이 있어 이 초안을 바로 공개할 수 없습니다.';
  }
}

async function run(form, action) {
  const controls = [...form.elements].filter(control => !control.disabled);
  controls.forEach(control => { control.disabled = true; });
  report('처리 중입니다…');
  try {
    await action();
  } catch (error) {
    report(error.message === 'Failed to fetch' ? '연결을 확인한 뒤 다시 시도해 주세요.' : error.message, true);
  } finally {
    controls.forEach(control => { control.disabled = false; });
  }
}

login.addEventListener('submit', event => {
  event.preventDefault();
  const password = login.elements.password.value;
  login.reset();
  run(login, async () => {
    const result = await request('POST', { password });
    if (result.setupRequired) {
      login.hidden = true;
      setup.hidden = false;
      report('최초 설정 코드와 앞으로 사용할 비밀번호를 입력해 주세요.');
      setup.elements.setupCode.focus();
      return;
    }
    token = result.token;
    if (!dirty) restoreEditor(await request('GET', undefined, '?edit'));
    login.hidden = true;
    report(dirty ? '다시 로그인했습니다. 수정한 내용을 공개할 수 있습니다.' : '공개 시간표를 불러왔습니다.');
    add.focus();
  });
});

document.querySelector('#back-to-login').addEventListener('click', () => {
  setup.reset();
  setup.hidden = true;
  login.hidden = false;
  report('');
  login.elements.password.focus();
});

setup.addEventListener('submit', event => {
  event.preventDefault();
  const { setupCode, newPassword, confirmPassword } = setup.elements;
  if (newPassword.value !== confirmPassword.value) {
    report('새 비밀번호와 확인 값이 일치하지 않습니다.', true);
    confirmPassword.focus();
    return;
  }
  const body = { password: '1234', setupCode: setupCode.value, newPassword: newPassword.value };
  run(setup, async () => {
    await request('POST', body);
    setup.reset();
    setup.hidden = true;
    login.hidden = false;
    report('새 비밀번호를 설정했습니다. 새 비밀번호로 로그인해 주세요.');
    login.elements.password.focus();
  });
});

add.addEventListener('click', () => {
  if (rows.children.length >= 150) return report('수업은 최대 150개까지 추가할 수 있습니다.', true);
  addRow();
  saveDraft();
});
editor.addEventListener('input', event => {
  if (event.target !== publishedMonth && event.target !== newMonth) saveDraft();
});

publishedMonth.addEventListener('change', () => {
  const target = publishedMonth.value;
  publishedMonth.value = availableMonths.includes(month) ? month : '';
  if (!target || target === month || (dirty && !confirm('현재 초안을 지우고 선택한 공개 월을 열까요?'))) return;
  run(editor, async () => {
    show(await request('GET', undefined, editQuery(target)));
    clearDraft();
    report('선택한 월의 공개본을 불러왔습니다.');
  });
});

document.querySelector('#copy-month').addEventListener('click', () => {
  const target = newMonth.value;
  if (!/^20\d{2}-(0[1-9]|1[0-2])$/.test(target)) return report('새 시간표의 연도와 월을 선택해 주세요.', true);
  if (availableMonths.includes(target)) return report('이미 공개된 월입니다. 공개 월 목록에서 선택해 주세요.', true);
  const source = availableMonths.find(value => value < target);
  if (!source) return report('선택한 월보다 이전에 공개된 시간표가 없습니다.', true);
  if (dirty && !confirm('현재 초안을 지우고 새 월의 초안을 만들까요?')) return;
  run(editor, async () => {
    const data = await request('GET', undefined, editQuery(source));
    if (data.availableMonths.includes(target)) return report('이미 공개된 월입니다. 공개본을 다시 불러와 주세요.', true);
    show({ ...data, month: target, title: monthLabel(target) + ' 수업 시간표' });
    saveDraft();
    report(monthLabel(source) + ' 공개본을 복사했습니다.');
  });
});

document.querySelector('#reload').addEventListener('click', () => {
  if (dirty && !confirm('작성 중인 내용이 사라집니다. 현재 공개본을 다시 불러올까요?')) return;
  run(editor, async () => {
    const data = await request('GET', undefined, editQuery(month));
    show({ ...data, title: data.title || monthLabel(data.month) + ' 수업 시간표' });
    clearDraft();
    report('현재 공개본을 불러왔습니다.');
  });
});
document.querySelector('#logout').addEventListener('click', () => {
  if (dirty && !draftSaved && !confirm('임시저장하지 못한 내용이 사라집니다. 로그아웃할까요?')) return;
  token = undefined;
  dirty = false;
  rows.replaceChildren();
  editor.hidden = true;
  login.hidden = false;
  report('로그아웃했습니다.');
  login.elements.password.focus();
});

editor.addEventListener('submit', event => {
  event.preventDefault();
  const data = editorData();
  if (data.rows.some(row => row.end && row.start >= row.end)) return report('종료 시간은 시작 시간보다 뒤여야 합니다.', true);
  const title = data.title.trim() || '수업 시간표';
  const prompt = data.rows.length ? `‘${title}’의 수업 ${data.rows.length}개를 공개할까요?` : '모든 수업을 공개 시간표에서 내릴까요?';
  if (!confirm(prompt)) return;
  run(editor, async () => {
    show(await request('PUT', data));
    clearDraft();
    report('시간표를 공개했습니다.');
  });
});
window.addEventListener('beforeunload', event => {
  if (dirty && !draftSaved) {
    event.preventDefault();
    event.returnValue = true;
  }
});
if (embedded) {
  document.querySelector('#logout').hidden = true;
  report('모니카 로그인 확인 중…');
  request('GET', undefined, '?edit').then(data => {
    restoreEditor(data);
    report('');
  }).catch(error => report(error.message, true));
} else {
  login.hidden = false;
}
