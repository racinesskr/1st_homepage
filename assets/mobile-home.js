(() => {
  const header = document.querySelector('header');
  const toggle = document.querySelector('#menu-toggle');
  const navigation = document.querySelector('#primary-navigation');
  const mobile = window.matchMedia('(max-width: 650px)');

  function closeMenu(restoreFocus = false) {
    header.classList.remove('menu-open');
    toggle.setAttribute('aria-expanded', 'false');
    if (restoreFocus) toggle.focus();
  }

  toggle.addEventListener('click', () => {
    const open = toggle.getAttribute('aria-expanded') !== 'true';
    header.classList.toggle('menu-open', open);
    toggle.setAttribute('aria-expanded', String(open));
    if (open && mobile.matches) navigation.querySelector('a').focus();
  });
  header.classList.add('has-mobile-menu');

  navigation.addEventListener('click', event => {
    if (mobile.matches && event.target.closest('a')) closeMenu(true);
  });
  document.addEventListener('keydown', event => {
    if (event.key === 'Escape' && header.classList.contains('menu-open')) closeMenu(true);
  });
  document.addEventListener('click', event => {
    if (!header.contains(event.target)) closeMenu();
  });
  header.addEventListener('focusout', event => {
    if (event.relatedTarget && !header.contains(event.relatedTarget)) closeMenu();
  });
  mobile.addEventListener('change', () => closeMenu(navigation.contains(document.activeElement) && mobile.matches));

  const reservation = document.querySelector('.mobile-reservation');
  if (Date.now() < Date.parse('2026-12-13T00:00:00+09:00')) reservation.hidden = false;
})();
