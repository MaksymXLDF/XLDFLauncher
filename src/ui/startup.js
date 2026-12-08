'use strict';

const localizer = XLDFLocale.createLocalizer(document);
localizer.use(new URLSearchParams(location.search).get('lang'));

window.xldfStartup?.onProgress(({ label, percent, lang }) => {
  if (lang && lang !== document.documentElement.lang) localizer.use(lang);
  document.getElementById('startup-status').textContent = localizer.text(label);
  document.getElementById('startup-percent').textContent = percent + '%';
  document.getElementById('startup-progress').value = percent;
});
