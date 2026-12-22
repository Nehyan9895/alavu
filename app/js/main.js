'use strict';
/* Boot. */
(async function boot() {
  if (await Sync.detect()) {                                           // served by our server: sign in, data is shared
    if (Sync.user) { try { await Sync.open(); } catch (e) { S = null; showSignIn(); toast(e.message); } } else showSignIn();
  } else {
    S = Store.load();
    if (S && S.demo && S.demoV !== 3) { seedDemo(); Store.save(); }    // an older sample: refresh it
    if (S) migrate(S); else showWelcome();                            // first open: ask the three questions
  }
  const h = location.hash.slice(1);
  if (NAV.some(n => n.id === h)) V.tab = h;
  render();
  await Photos.open();
  hydratePhotos();
  window.addEventListener('hashchange', () => {
    const t = location.hash.slice(1);
    if (NAV.some(n => n.id === t) && (t !== V.tab || V.jobId)) { V.tab = t; V.jobId = null; render(); }
  });
})();
