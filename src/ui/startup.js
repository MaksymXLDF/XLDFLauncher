'use strict';

window.xldfStartup?.onProgress(({ label, percent }) => {
  document.getElementById('startup-status').textContent = label;
  document.getElementById('startup-percent').textContent = percent + '%';
  document.getElementById('startup-progress').value = percent;
});
