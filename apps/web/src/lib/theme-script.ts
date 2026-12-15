export const THEME_KEY = 'k1:theme';

/** Inline script for <head> that applies the saved theme before first paint. */
export const THEME_BOOTSTRAP = `(function(){try{var p=localStorage.getItem('${THEME_KEY}')||'system';var d=p==='dark'||(p==='system'&&window.matchMedia('(prefers-color-scheme: dark)').matches);document.documentElement.dataset.theme=d?'dark':'light';}catch(e){}})();`;
