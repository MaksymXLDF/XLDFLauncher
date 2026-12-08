'use strict';

const localizer = XLDFLocale.createLocalizer(document);
localizer.use(new URLSearchParams(location.search).get('lang'));
document.title = localizer.text(document.title);

const stage = document.querySelector('#update-stage');
const percentLabel = document.querySelector('#update-percentage');
const bar = document.querySelector('#update-screen-progress');
const recovery = document.querySelector('#open-previous-launcher');

window.launcherUpdate.onStatus(({ text, percent, failed }) => {
  stage.textContent = localizer.text(text);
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
    stage.textContent = localizer.text('Could not reopen the launcher. Open it from the Start menu.');
    recovery.disabled = false;
  }
});
