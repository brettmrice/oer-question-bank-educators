(function () {
  try {
    const saved = localStorage.getItem('oer_theme');
    const theme =
      saved === 'dark' || saved === 'light'
        ? saved
        : window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches
          ? 'dark'
          : 'light';
    document.documentElement.setAttribute('data-theme', theme);
  } catch {
    // Ignore storage access errors in restricted environments
  }
})();
