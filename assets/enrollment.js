async function showCurrentEnrollment() {
  const response = await fetch('/api/schedule', { cache: 'no-store' });
  if (!response.ok) return;
  const schedule = await response.json();
  if (!/^20\d{2}-(0[1-9]|1[0-2])$/.test(schedule.month)) return;

  const [year, month] = schedule.month.split('-');
  document.querySelector('#enrollment-heading').textContent = `${year}년 ${Number(month)}월 수업 안내`;
  document.querySelector('#enrollment-schedule').href = '/schedule/?month=' + schedule.month;
}

showCurrentEnrollment().catch(() => {
  // The general timetable and telephone links remain available if the request fails.
});
