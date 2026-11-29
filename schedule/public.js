const weekdays = ['월', '화', '수', '목', '금', '토', '일'];
const gradeCollator = new Intl.Collator('ko', { numeric: true });
const elementaryTones = ['yellow', 'orange', 'green', 'sky', 'light-sky', 'purple'];

function timeLabel(row) {
  return row.end ? `${row.start}–${row.end}` : row.start;
}

function gradeLabels(grade) {
  return [...new Set(grade.split(',').map(label => label.trim()).filter(Boolean))];
}

function shortGrade(label) {
  return label
    .replace(/^(초|중|고)(?:등(?:학교|부)?|학교)?\s*(?=\d)/, '$1')
    .replace(/\s*학년/g, '');
}

function gradeTone(label) {
  if (/^7\s*세$/.test(label)) return 'pink';
  if (/^중/.test(label)) return 'ivory';
  const elementary = label.match(/^(?:초(?:등(?:학교|부)?)?\s*)?([1-6])\s*학년$/);
  return elementary ? elementaryTones[Number(elementary[1]) - 1] : 'neutral';
}

function colorEntry(entry, grade, name = '') {
  const tones = name.replace(/\s/g, '').startsWith('교과수학') ? ['ivory'] :
    [...new Set(gradeLabels(grade).map(gradeTone))];
  if (!tones.length) return;
  const colors = tones.map(tone => `var(--grade-${tone})`);
  const fill = colors.length === 1 ? colors[0] : `linear-gradient(110deg, ${colors.join(', ')})`;
  entry.style.setProperty('--grade-fill', fill);
}

function addRowHeading(line, label) {
  const heading = document.createElement('th');
  heading.scope = 'row';
  heading.textContent = label;
  line.append(heading);
  return heading;
}

function programName(label) {
  const name = document.createElement('strong');
  const compactName = 'CNI 통합과학 G';
  if (label === compactName || label === compactName + ' (속성)') {
    const title = document.createElement('span');
    title.className = 'compact-cni-name';
    const detail = document.createElement('span');
    detail.className = 'compact-cni-detail';
    detail.textContent = '통합과학 G';
    title.append('CNI ', detail);
    name.append(title, label.slice(compactName.length));
  } else {
    name.textContent = label;
  }
  return name;
}

function groupCurriculumMath(classes) {
  const grouped = new Map();
  const entries = [];
  for (const row of classes) {
    const grades = gradeLabels(row.grade).map(shortGrade);
    if (!/^교과수학(?:반)?$/.test(row.name.replace(/\s/g, '')) ||
        subjectColumn(row.subject) !== '수학' ||
        !grades.length || !grades.every(grade => /^(?:초[1-6]|중[1-3])$/.test(grade))) {
      entries.push(row);
      continue;
    }
    for (const grade of grades) {
      const range = grade.startsWith('중') ? '중1~중3' :
        Number(grade[1]) <= 3 ? '초1~초3' : '초4~초6';
      if (grouped.has(range)) {
        const entry = grouped.get(range);
        if (entry.end !== row.end) entry.end = '';
        continue;
      }
      const entry = { ...row, name: '교과수학반 ' + range, grade: '' };
      grouped.set(range, entry);
      entries.push(entry);
    }
  }
  return entries;
}

function renderByDay(rows, table, firstDay, lastDay) {
  table.replaceChildren();
  const slots = new Map();
  for (const row of rows) {
    if (row.day < firstDay || row.day > lastDay) continue;
    const time = row.start;
    if (!slots.has(time)) slots.set(time, Array.from({ length: lastDay - firstDay + 1 }, () => []));
    slots.get(time)[row.day - firstDay].push(row);
  }
  for (const [time, days] of [...slots].sort(([a], [b]) => a.localeCompare(b))) {
    const line = table.insertRow();
    addRowHeading(line, time);
    for (const classes of days) {
      const cell = line.insertCell();
      for (const row of groupCurriculumMath(classes)) {
        const entry = document.createElement('p');
        entry.className = 'class-entry';
        entry.title = row.subject;
        colorEntry(entry, row.grade, row.name);
        const name = programName(row.name);
        const detail = document.createElement('small');
        const grades = gradeLabels(row.grade).map(shortGrade).join('·');
        detail.textContent = [row.subject, grades, row.end ? `${row.end}까지` : ''].filter(Boolean).join(' · ');
        entry.append(name, detail);
        cell.append(entry);
      }
      if (!classes.length) cell.textContent = '–';
    }
  }
}

function subjectColumn(subject) {
  const science = subject.includes('과학');
  const math = subject.includes('수학');
  if (science && !math) return '과학';
  if (math && !science) return '수학';
  return '기타';
}

function schoolLevel(grade) {
  if (/유치|\d+\s*세/.test(grade)) return 0;
  if (/^중/.test(grade)) return 2;
  if (/^고/.test(grade)) return 3;
  if (/^초|^\d+\s*학년/.test(grade)) return 1;
  return 4;
}

function compareGrades(a, b) {
  return schoolLevel(a) - schoolLevel(b) || gradeCollator.compare(a, b);
}

function renderPrograms(cell, rows, subject, grade) {
  const programs = new Map();
  for (const row of rows) {
    const key = JSON.stringify([row.name, row.subject]);
    if (!programs.has(key)) programs.set(key, { name: row.name, subject: row.subject, slots: new Map() });
    const { slots } = programs.get(key);
    if (!slots.has(row.day)) slots.set(row.day, new Set());
    slots.get(row.day).add(timeLabel(row));
  }
  if (!programs.size) cell.textContent = '–';
  for (const program of programs.values()) {
    const entry = document.createElement('p');
    entry.className = 'program-entry';
    colorEntry(entry, grade, program.name);
    entry.append(programName(program.name));
    if (program.subject !== subject) {
      const detail = document.createElement('small');
      detail.textContent = ' · ' + program.subject;
      entry.append(detail);
    }
    for (const [day, labels] of [...program.slots].sort(([a], [b]) => a - b)) {
      const slot = document.createElement('span');
      slot.className = 'program-slot';
      const dayName = document.createElement('b');
      dayName.textContent = weekdays[day - 1];
      const times = document.createElement('span');
      times.className = 'program-times';
      times.textContent = [...labels].sort().join(', ');
      slot.append(dayName, times);
      entry.append(slot);
    }
    cell.append(entry);
  }
}

function renderByGrade(rows, table, otherHeading) {
  const grades = new Map();
  const subjects = ['과학', '수학'];
  let hasOther = false;
  for (const row of rows) {
    const subject = subjectColumn(row.subject);
    for (const grade of gradeLabels(row.grade)) {
      if (!grades.has(grade)) grades.set(grade, []);
      grades.get(grade).push({ row, subject });
    }
    if (subject === '기타') hasOther = true;
  }
  otherHeading.hidden = !hasOther;
  if (hasOther) subjects.push('기타');
  const labels = [...grades.keys()].sort(compareGrades);
  for (const grade of labels) {
    const line = table.insertRow();
    colorEntry(addRowHeading(line, shortGrade(grade)), grade);
    for (const subject of subjects) {
      const classes = grades.get(grade).filter(item => item.subject === subject).map(item => item.row);
      renderPrograms(line.insertCell(), classes, subject, grade);
    }
  }
}

function createScheduleView(root) {
  const views = root.querySelector('#schedule-views');
  const buttons = [...views.querySelectorAll('button')];
  const panels = new Map(buttons.map(button => [
    button.dataset.scheduleView, root.querySelector('#' + button.getAttribute('aria-controls'))
  ]));
  const status = root.querySelector('#schedule-status');
  const heading = root.querySelector('#schedule-heading');
  const gradeFilter = root.querySelector('#schedule-filter');
  const subjectFilter = root.querySelector('#schedule-subject-filter');
  const subjectSelect = root.querySelector('#schedule-subject');
  const gradeSelect = root.querySelector('#schedule-grade');
  const updated = root.querySelector('#updated');
  const dayRows = root.querySelector('#schedule-rows');
  const mobileRows = root.querySelector('#mobile-day-rows');
  const dayButtons = [...root.querySelectorAll('#schedule-days button')];
  const mobileHeading = root.querySelector('#mobile-day-heading');
  const mobileEmpty = root.querySelector('#mobile-day-empty');
  const mobileTable = root.querySelector('#mobile-day-table');
  let selectedDay = 1;
  const saturdayRows = root.querySelector('#saturday-rows');
  const weekdaySchedule = root.querySelector('#weekday-schedule');
  const saturdaySchedule = root.querySelector('#saturday-schedule');
  const gradeRows = root.querySelector('#grade-rows');
  const otherHeading = root.querySelector('#grade-other');
  const date = new Intl.DateTimeFormat('ko-KR', { dateStyle: 'medium', timeZone: 'Asia/Seoul' });
  let selected = 'day';
  let scheduleRows = [];

  function showSelected() {
    subjectFilter.hidden = views.hidden || selected !== 'day';
    gradeFilter.hidden = views.hidden || selected !== 'grade';
    for (const [view, panel] of panels) panel.hidden = views.hidden || view !== selected;
    const emptyDay = selected === 'day' && !dayRows.rows.length && !saturdayRows.rows.length;
    status.textContent = views.hidden ? '공개된 시간표가 아직 없습니다. 수업 시간은 센터로 문의해 주세요.' :
      emptyDay ? (subjectSelect.value ? '선택한 과목의 월~토 수업이 없습니다.' : '공개된 월~토 수업이 없습니다.') : selected === 'grade' ? '휴대폰에서는 표를 좌우로 밀어 볼 수 있습니다.' : '휴대폰에서는 요일을 선택해 수업을 확인하세요.';
    for (const button of buttons) button.setAttribute('aria-pressed', String(button.dataset.scheduleView === selected));
  }

  for (const button of dayButtons) {
    button.addEventListener('click', () => {
      selectedDay = Number(button.dataset.day);
      renderMobileDay();
    });
  }

  function renderMobileDay() {
    const subject = subjectSelect.value;
    const visible = subject ? scheduleRows.filter(row => subjectColumn(row.subject) === subject) : scheduleRows;
    renderByDay(visible, mobileRows, selectedDay, selectedDay);
    mobileHeading.textContent = weekdays[selectedDay - 1] + '요일 수업 시간표';
    mobileEmpty.hidden = !!mobileRows.rows.length;
    mobileTable.hidden = !mobileRows.rows.length;
    for (const button of dayButtons) {
      button.setAttribute('aria-pressed', String(Number(button.dataset.day) === selectedDay));
    }
  }

  for (const button of buttons) {
    button.addEventListener('click', () => {
      selected = button.dataset.scheduleView;
      showSelected();
    });
  }

  function renderDayTable() {
    const subject = subjectSelect.value;
    const visible = subject ? scheduleRows.filter(row => subjectColumn(row.subject) === subject) : scheduleRows;
    renderByDay(visible, dayRows, 1, 5);
    renderByDay(visible, saturdayRows, 6, 6);
    weekdaySchedule.hidden = !dayRows.rows.length;
    saturdaySchedule.hidden = !saturdayRows.rows.length;
    renderMobileDay();
  }

  function renderGradeTable() {
    gradeRows.replaceChildren();
    const grade = gradeSelect.value;
    const visible = grade ? scheduleRows.filter(row => gradeLabels(row.grade).includes(grade)) : scheduleRows;
    renderByGrade(grade ? visible.map(row => ({ ...row, grade })) : visible, gradeRows, otherHeading);
  }

  subjectSelect.addEventListener('change', () => {
    renderDayTable();
    showSelected();
  });
  gradeSelect.addEventListener('change', renderGradeTable);

  return ({ rows, title, updatedAt }) => {
    scheduleRows = rows;
    selectedDay = rows.some(row => row.day === selectedDay) ? selectedDay : rows.find(row => row.day >= 1 && row.day <= 6)?.day ?? 1;
    heading.textContent = title === '11월 수업 시간표' ? '2026년 11월 수업 시간표' : title || '수업 시간표 보기';
    const previousGrade = gradeSelect.value;
    const grades = [...new Set(rows.flatMap(row => gradeLabels(row.grade)))].sort(compareGrades);
    gradeSelect.options.length = 1;
    for (const grade of grades) gradeSelect.add(new Option(shortGrade(grade), grade));
    gradeSelect.value = grades.includes(previousGrade) ? previousGrade : '';
    views.hidden = !rows.length;
    const previousSubject = subjectSelect.value;
    const subjects = ['과학', '수학'];
    if (rows.some(row => row.day <= 6 && subjectColumn(row.subject) === '기타')) subjects.push('기타');
    subjectSelect.options.length = 1;
    for (const subject of subjects) subjectSelect.add(new Option(subject, subject));
    subjectSelect.value = subjects.includes(previousSubject) ? previousSubject : '';
    renderDayTable();
    renderGradeTable();
    updated.textContent = updatedAt ? `업데이트 ${date.format(new Date(updatedAt))}` : '';
    showSelected();
  };
}

const renderSchedule = createScheduleView(document);

async function loadSchedule() {
  const requestedMonth = new URLSearchParams(window.location.search).get('month');
  const query = requestedMonth ? '?month=' + encodeURIComponent(requestedMonth) : '';
  const response = await fetch('/api/schedule' + query, { cache: 'no-store' });
  if (!response.ok) throw new Error('Schedule unavailable');
  const schedule = await response.json();
  const nav = document.querySelector('#schedule-months');
  for (const month of schedule.availableMonths) {
    const link = document.createElement('a');
    link.className = 'button secondary';
    link.dataset.month = month;
    link.href = '?month=' + month;
    link.textContent = `${month.slice(0, 4)}년 ${Number(month.slice(5))}월 시간표`;
    if (month === schedule.month) link.setAttribute('aria-current', 'page');
    nav.append(link);
  }
  nav.hidden = false;
  if (schedule.month === '2026-12') {
    schedule.rows = schedule.rows.map(row => ({
      ...row,
      end: '',
      grade: row.grade === '대상 학년 문의' ? '' : row.grade
    }));
  }
  renderSchedule(schedule);
}

loadSchedule().catch(() => {
  document.querySelector('#schedule-status').textContent =
    '시간표를 불러오지 못했습니다. 잠시 후 다시 시도하거나 센터에 문의해 주세요.';
});
