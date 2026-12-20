(() => {
  if (window.location.pathname !== '/') return;

  const documentRoot = document.documentElement;
  // Match the customer shell before downloading or revealing the welcome art.
  const desktop = window.matchMedia(documentRoot.dataset.desktopQuery);
  if (desktop.matches) return;
  const welcomeKey = 'tiger345.tet2027.welcome';
  try {
    if (sessionStorage.getItem(welcomeKey)) {
      documentRoot.dataset.tetHome = 'ready';
      document.addEventListener('DOMContentLoaded', () => document.getElementById('tet-startup')?.remove(), { once: true });
      return;
    }
  } catch {
    // Storage can be blocked. Keep the first-visit flow usable.
  }

  documentRoot.dataset.tetHome = 'preparing';
  documentRoot.dataset.tetStartup = 'showing';
  const welcomePicture = document.createElement('picture');
  const wideArtwork = document.createElement('source');
  wideArtwork.media = '(min-aspect-ratio: 3/5)';
  wideArtwork.srcset = '/images/hero/tet-welcome-wide.webp';
  const welcomeArtwork = new Image(900, 1600);
  welcomePicture.append(wideArtwork, welcomeArtwork);
  welcomeArtwork.alt = '';
  welcomeArtwork.fetchPriority = 'high';
  welcomeArtwork.src = '/images/hero/tet-welcome.webp';

  const preload = document.createElement('link');
  preload.rel = 'preload';
  preload.as = 'image';
  preload.href = '/images/hero/tet-fruit-tray.webp';
  document.head.append(preload);

  const markupObserver = new MutationObserver(() => {
    const app = document.getElementById('root');
    const splash = document.getElementById('tet-startup');
    if (!app || !splash) return;

    markupObserver.disconnect();
    prepareHome(app, splash);
  });
  markupObserver.observe(documentRoot, { childList: true, subtree: true });

  function prepareHome(app, splash) {
    const continueButton = document.getElementById('tet-continue');
    let homeReady = false;
    let welcomeReady = false;
    let continueRequested = false;

    app.inert = true;

    function reveal() {
      if (documentRoot.dataset.tetHome !== 'preparing') return;

      appObserver.disconnect();
      window.clearTimeout(deadline);
      window.removeEventListener('keydown', onKeyDown);
      desktop.removeEventListener('change', onDisplayChange);
      documentRoot.dataset.tetHome = 'ready';

      splash.inert = true;
      documentRoot.dataset.tetStartup = 'closing';
      function finish() {
        app.inert = false;
        delete documentRoot.dataset.tetStartup;
        splash.remove();
      }

      // Only wait for the overlay fade, never the looping petal animations.
      const fade = splash.getAnimations().find(animation => animation.animationName === 'tet-startup-fade');
      if (fade) void fade.finished.then(finish, finish);
      else finish();
    }

    function onDisplayChange() {
      if (desktop.matches) reveal();
    }

    function update() {
      if (!homeReady || documentRoot.dataset.tetHome !== 'preparing') return;

      if (continueRequested) {
        reveal();
      } else if (welcomeReady) {
        window.clearTimeout(deadline);
        continueButton.hidden = false;
        continueButton.focus({ preventScroll: true });
      }
    }

    function requestContinue() {
      try {
        sessionStorage.setItem(welcomeKey, 'dismissed');
      } catch {
        // Dismissing the welcome must never depend on browser storage.
      }
      continueRequested = true;
      update();
    }

    function onKeyDown(event) {
      if (event.key === 'Escape') requestContinue();
    }

    function checkHome() {
      if (!app.firstElementChild) return;

      appObserver.disconnect();
      const bannerImages = Array.from(app.querySelectorAll('.tet-banner-art img'));
      // Start font selection for the committed layout before reading fonts.ready.
      app.getBoundingClientRect();
      void Promise.allSettled([...bannerImages.map(image => image.decode()), document.fonts.ready]).then(() => {
        homeReady = true;
        update();
      });
    }

    const appObserver = new MutationObserver(checkHome);
    const deadline = window.setTimeout(reveal, 5000);
    appObserver.observe(app, { childList: true });
    checkHome();

    continueButton.addEventListener('click', requestContinue);
    window.addEventListener('keydown', onKeyDown);
    desktop.addEventListener('change', onDisplayChange);
    onDisplayChange();
    splash.prepend(welcomePicture);
    void welcomeArtwork.decode().then(() => {
      welcomePicture.dataset.decoded = '';
      welcomeReady = true;
      update();
    }, requestContinue);
  }
})();
