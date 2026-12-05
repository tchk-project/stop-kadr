'use strict';

(() => {
  if (document.body?.hasAttribute('data-preview')) return;

  const isHttp = /^https?:$/.test(location.protocol);
  const isStandalone = Boolean(
    window.matchMedia?.('(display-mode: standalone)').matches ||
    window.navigator.standalone === true
  );
  const ua = navigator.userAgent || '';
  const isIosSafari = (
    (/iPad|iPhone|iPod/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)) &&
    /Safari/.test(ua) &&
    !/CriOS|FxiOS|EdgiOS|OPiOS|YaBrowser/.test(ua)
  );

  let deferredPrompt = null;
  let installed = isStandalone;
  let offlineReady = false;
  let mountedFooter = null;
  let installButton = null;
  let offlineBadge = null;
  let iosDialog = null;

  function ensureIosDialog() {
    if (iosDialog) return iosDialog;
    const dialog = document.createElement('dialog');
    dialog.className = 'pwa-install-dialog';
    dialog.setAttribute('aria-labelledby', 'pwa-ios-title');

    const title = document.createElement('h2');
    title.id = 'pwa-ios-title';
    title.textContent = 'Как установить «Стоп-кадр» на iPhone или iPad';

    const lead = document.createElement('p');
    lead.textContent = 'Игра откроется на весь экран как обычное приложение, и все 17 историй будут работать без интернета.';

    const list = document.createElement('ol');
    for (const step of [
      'Нажми кнопку «Поделиться» внизу экрана Safari (квадрат со стрелкой вверх).',
      'Прокрути список вниз и выбери «На экран „Домой“».',
      'Нажми «Добавить» в правом верхнем углу.'
    ]) {
      const item = document.createElement('li');
      item.textContent = step;
      list.append(item);
    }

    const close = document.createElement('button');
    close.type = 'button';
    close.className = 'pwa-dialog-close';
    close.textContent = 'Понятно';
    close.onclick = () => dialog.close();

    dialog.addEventListener('click', event => {
      if (event.target === dialog) dialog.close();
    });

    dialog.append(title, lead, list, close);
    document.body.append(dialog);
    iosDialog = dialog;
    return dialog;
  }

  function updateControls() {
    if (!mountedFooter) return;

    const canPrompt = !installed && Boolean(deferredPrompt || isIosSafari);
    if (canPrompt) {
      if (!installButton) {
        installButton = document.createElement('button');
        installButton.type = 'button';
        installButton.className = 'pwa-install-btn';
        installButton.textContent = 'Установить как приложение';
        installButton.onclick = async () => {
          if (deferredPrompt) {
            const promptEvent = deferredPrompt;
            deferredPrompt = null;
            try {
              await promptEvent.prompt();
              const choice = await promptEvent.userChoice;
              if (choice?.outcome === 'accepted') installed = true;
            } catch { /* Ignore cancelled or unsupported prompt errors. */ }
            updateControls();
            return;
          }
          if (isIosSafari) {
            const dialog = ensureIosDialog();
            if (typeof dialog.showModal === 'function') dialog.showModal();
            else dialog.setAttribute('open', '');
          }
        };
        mountedFooter.append(installButton);
      }
      installButton.hidden = false;
    } else if (installButton) {
      installButton.hidden = true;
    }

    if (offlineReady) {
      if (!offlineBadge) {
        offlineBadge = document.createElement('span');
        offlineBadge.className = 'pwa-offline-ready';
        offlineBadge.textContent = 'Работает без интернета';
        mountedFooter.append(offlineBadge);
      }
      offlineBadge.hidden = false;
    }
  }

  window.addEventListener('beforeinstallprompt', event => {
    event.preventDefault();
    deferredPrompt = event;
    updateControls();
  });

  window.addEventListener('appinstalled', () => {
    installed = true;
    deferredPrompt = null;
    updateControls();
  });

  if (isHttp && 'serviceWorker' in navigator) {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('./sw.js', { scope: './' }).then(registration => {
        if (registration.active && navigator.serviceWorker.controller) {
          offlineReady = true;
          document.documentElement.dataset.offlineReady = '1';
          updateControls();
        }
        return navigator.serviceWorker.ready;
      }).then(() => {
        offlineReady = true;
        document.documentElement.dataset.offlineReady = '1';
        updateControls();
      }).catch(() => { /* SW registration is progressive enhancement. */ });
    });
  }

  window.stopKadrPwa = {
    mountFooter(footer) {
      mountedFooter = footer;
      installButton = null;
      offlineBadge = null;
      updateControls();
    }
  };
})();
