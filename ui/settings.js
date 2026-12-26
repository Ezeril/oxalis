const invoke = (command, args) => {
  const fn = window.__TAURI_INTERNALS__?.invoke;
  if (typeof fn !== "function") throw new Error("Interface Tauri indisponible");
  return fn(command, args);
};

const byId = (id) => document.getElementById(id);
const status = byId("status");
const save = byId("save");
const form = byId("settings-form");
let loadedConfig = null;

const setStatus = (message, kind = "") => {
  status.textContent = message;
  status.className = kind;
};

const setBusy = (busy) => {
  save.disabled = busy;
  byId("reload").disabled = busy;
};

const escapeHtml = (value) => String(value)
  .replaceAll("&", "&amp;")
  .replaceAll("<", "&lt;")
  .replaceAll(">", "&gt;")
  .replaceAll('"', "&quot;")
  .replaceAll("'", "&#039;");

const renderPlugins = (plugins) => {
  const container = byId("plugins");
  if (!plugins.length) {
    container.innerHTML = '<p class="empty">Aucun plugin intégré disponible.</p>';
    return;
  }
  container.innerHTML = plugins.map((plugin) => {
    const state = plugin.state === "running" ? "Actif" : plugin.state === "failed" ? "Échec" : "Arrêté";
    const details = plugin.error ? `<p class="plugin-description">${escapeHtml(plugin.error)}</p>` : "";
    const dependencies = plugin.dependencies.length
      ? `Dépendances : ${plugin.dependencies.map(escapeHtml).join(", ")}`
      : "Aucune dépendance";
    const toggle = plugin.required
      ? '<span class="hint">Toujours actif</span>'
      : `<label class="plugin-actions"><input type="checkbox" data-plugin-id="${escapeHtml(plugin.id)}" ${plugin.enabled ? "checked" : ""} /> Activer au démarrage</label>`;
    const authors = plugin.authors.length ? `Par ${plugin.authors.map(escapeHtml).join(", ")}` : "Auteur non renseigné";
    const permissions = plugin.permissions.length ? `Permissions : ${plugin.permissions.map(escapeHtml).join(", ")}` : "Aucune permission";
    const forced = plugin.forcedByDependency
      ? '<p class="plugin-note">Démarré automatiquement car un autre plugin actif en dépend.</p>'
      : "";
    return `<article class="plugin">
      <div class="plugin-head">
        <div><div class="plugin-name">${escapeHtml(plugin.name)}</div><div class="plugin-id">${escapeHtml(plugin.id)} · v${escapeHtml(plugin.version)}</div></div>
        <span class="badge ${plugin.state}">${state}</span>
      </div>
      <p class="plugin-description">${escapeHtml(plugin.description || "Aucune description.")}</p>
      ${details}
      ${forced}
      <div class="plugin-meta"><span>${escapeHtml(authors)}</span><span>${dependencies}</span></div>
      <div class="plugin-permissions">${permissions}</div>
      ${toggle}
    </article>`;
  }).join("");
};

const load = async () => {
  setBusy(true);
  setStatus("Chargement…");
  try {
    const config = await invoke("get_config");
    loadedConfig = config;
    byId("client-url").value = config.general.client_url;
    byId("safe-mode").checked = config.general.safe_mode;
    byId("start-minimized").checked = config.general.start_minimized;
    byId("custom-titlebar").checked = config.general.custom_titlebar;
    byId("screen-share-picker").checked = config.general.screen_share_picker;
    const plugins = await invoke("get_plugins");
    renderPlugins(plugins);
    setStatus(`${plugins.length} plugin(s) détecté(s).`, "success");
  } catch (error) {
    setStatus(String(error), "error");
  } finally {
    setBusy(false);
  }
};

byId("plugins").addEventListener("change", (event) => {
  const input = event.target;
  if (!(input instanceof HTMLInputElement) || !input.matches("[data-plugin-id]")) return;
  const id = input.dataset.pluginId;
  if (!id) return;
  loadedConfig = loadedConfig || { plugins: {} };
  loadedConfig.plugins = loadedConfig.plugins || {};
  loadedConfig.plugins[id] = {
    ...(loadedConfig.plugins[id] || {}),
    enabled: input.checked,
  };
  setStatus("Modification non enregistrée.");
});

form.addEventListener("submit", async (event) => {
  event.preventDefault();
  setBusy(true);
  setStatus("Enregistrement…");
  const config = {
    ...(loadedConfig || {}),
    schema_version: loadedConfig?.schema_version || 1,
    general: {
      ...(loadedConfig?.general || {}),
      client_url: byId("client-url").value.trim(),
      safe_mode: byId("safe-mode").checked,
      start_minimized: byId("start-minimized").checked,
      custom_titlebar: byId("custom-titlebar").checked,
      screen_share_picker: byId("screen-share-picker").checked,
    },
    plugins: loadedConfig?.plugins || {},
  };
  try {
    await invoke("save_config", { config });
    setStatus("Enregistré. Redémarre Oxalis pour appliquer les changements.", "success");
  } catch (error) {
    setStatus(String(error), "error");
  } finally {
    setBusy(false);
  }
});

byId("reload").addEventListener("click", load);
load();
