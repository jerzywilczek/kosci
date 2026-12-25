// Light or dark look. A classic script in <head>, so the page never flashes the wrong one.
// The choice belongs to this device, so it is kept apart from the games and their backups.
(() => {
  const KEY = 'kosci.wyglad';
  const system = matchMedia('(prefers-color-scheme: dark)');
  let choice = 'auto';
  try {
    choice = localStorage.getItem(KEY) ?? 'auto';
  } catch { /* storage blocked: follow the device */ }
  if (!['auto', 'light', 'dark'].includes(choice)) choice = 'auto';

  function apply() {
    const dark = choice === 'dark' || (choice === 'auto' && system.matches);
    document.documentElement.dataset.look = dark ? 'dark' : 'light';
    document.querySelector('meta[name=theme-color]')?.setAttribute('content', dark ? '#262624' : '#faf9f5');
  }

  window.kosciTheme = {
    get: () => choice,
    set(value) {
      choice = value;
      try {
        localStorage.setItem(KEY, value);
      } catch { /* still applies until the app is closed */ }
      apply();
    },
  };
  system.addEventListener('change', apply);
  apply();
})();
