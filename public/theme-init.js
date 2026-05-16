;(function () {
  try {
    var theme = localStorage.getItem('theme')
    var prefersDark = window.matchMedia('(prefers-color-scheme: dark)').matches
    if (theme === 'dark' || (theme !== 'light' && prefersDark)) {
      document.documentElement.classList.add('dark')
    }
  } catch (_) {
    /* ignore theme bootstrap failures */
  }
})()
