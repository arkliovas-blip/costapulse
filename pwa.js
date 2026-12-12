(() => {
  if (document.documentElement.dataset.edition !== "static") return;
  let installPrompt = null;
  const button = document.getElementById("installApp");
  window.addEventListener("beforeinstallprompt", event => {
    event.preventDefault();
    installPrompt = event;
    button.hidden = false;
  });
  window.addEventListener("appinstalled", () => { button.hidden = true; installPrompt = null; });
  button.addEventListener("click", async () => {
    if (!installPrompt) return;
    const prompt = installPrompt;
    installPrompt = null;
    button.hidden = true;
    try { await prompt.prompt(); await prompt.userChoice; }
    catch (error) { console.error("CostaPulse installation prompt failed:", error); }
  });
  if ("serviceWorker" in navigator && window.isSecureContext) {
    navigator.serviceWorker.register("./service-worker.js").catch(error => {
      console.error("CostaPulse offline support unavailable:", error);
      document.getElementById("pwaNotice").textContent = CostaI18n.t("Offline support unavailable. Use this dashboard online.");
    });
  }
})();
