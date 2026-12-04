'use strict';

const stage = document.querySelector('#update-stage');
const percentLabel = document.querySelector('#update-percentage');
const bar = document.querySelector('#update-screen-progress');
const recovery = document.querySelector('#open-previous-launcher');

window.launcherUpdate.onStatus(({ text, percent, failed }) => {
  stage.textContent = text;
  const hasPercent = Number.isFinite(percent);
  percentLabel.textContent = hasPercent ? percent + '%' : '';
  if (hasPercent) bar.value = percent;
  else bar.removeAttribute('value');
  bar.hidden = failed;
  recovery.hidden = !failed;
});

recovery.addEventListener('click', async () => {
  recovery.disabled = true;
  try {
    await window.launcherUpdate.openLauncher();
  } catch {
    stage.textContent = 'Could not reopen the launcher. Open it from the Start menu.';
    recovery.disabled = false;
  }
});
