import { createBCDice, distribution } from "bcdice-wasm";

const historyLimit = 30;

{
  const q = id => document.getElementById(id);
  const system = q("system"), command = q("command"), roll = q("roll"), retry = q("retry");
  const list = q("history-list"), help = q("help");
  let engine, current, fetching = true, retryAction = null;
  let composing = false;

  function state(busy, message, {error = false, again = null, keepInput = false} = {}) {
    fetching = busy;
    retryAction = again;
    q("busy").hidden = !busy;
    q("status").dataset.error = String(error);
    q("status-text").textContent = message;
    q("status-line").hidden = !message;
    retry.hidden = !again;
    system.disabled = busy || !engine;
    command.disabled = !current || (busy && !keepInput);
    roll.disabled = busy || !current;
  }

  function option(id, label) {
    const o = document.createElement("option");
    o.value = id;
    o.textContent = label;
    return o;
  }

  function showHelp(meta) {
    help.textContent = meta?.help ?? "";
    help.hidden = !meta?.help;
    help.scrollTop = 0;
  }

  async function select(id, {focus = false} = {}) {
    current = null;
    showHelp(null);
    state(true, "ゲームシステムを読み込んでいます…");
    try {
      const info = await engine.loadGameSystem(id);
      if (!info || info.id !== id || typeof info.name !== "string") throw new Error("Invalid game metadata");
      current = info;
      const item = [...system.options].find(element => element.value === id);
      if (item && info.name && info.name !== id) item.textContent = info.name;
      showHelp(info);
      state(false, "");
      if (focus) command.focus({preventScroll: true});
    } catch {
      state(false, "システムを読み込めませんでした。",
        {error: true, again: () => select(id, {focus: true})});
    }
  }

  async function start() {
    engine = null;
    current = null;
    state(true, "BCDiceを初期化しています…");
    try {
      const candidate = await createBCDice({ assetBaseURL: new URL(`./assets/${distribution}/`, document.baseURI) });
      const ids = [...candidate.listSystems()];
      if (!ids.length || ids.some(v => typeof v !== "string" || !v) || new Set(ids).size !== ids.length) {
        throw new Error("Invalid system catalog");
      }
      engine = candidate;

      system.replaceChildren(...ids.map(id => option(id, id)));
      system.value = ids.includes("DiceBot") ? "DiceBot" : ids[0];
      await select(system.value);
    } catch {
      engine = null;
      state(false, "初期化できませんでした。",
        {error: true, again: start});
    }
  }

  function append(commandText, systemName, result) {
    const entry = document.createElement("li");
    const recall = document.createElement("button");
    recall.type = "button";
    recall.className = "sent";
    recall.textContent = commandText;
    recall.title = "コマンド欄に戻す";
    recall.addEventListener("click", () => {
      if (command.disabled) return;
      command.value = commandText;
      command.focus({preventScroll: true});
      command.select();
    });
    const meta = document.createElement("span");
    meta.className = "chat-meta";
    meta.textContent = systemName + (result?.secret ? " · シークレット" : "");
    const msg = document.createElement("p");
    msg.className = "received";
    msg.textContent = result?.text ?? "認識できないコマンドです。";
    entry.append(recall, meta, msg);
    const history = q("history");
    history.hidden = false;
    list.append(entry);
    while (list.children.length > historyLimit) list.firstElementChild.remove();
    history.scrollTop = history.scrollHeight;
  }

  system.addEventListener("change", () => {
    if (!fetching && system.value) void select(system.value);
  });
  retry.addEventListener("click", () => {
    if (!fetching) void retryAction?.();
  });
  command.addEventListener("compositionstart", () => { composing = true; });
  command.addEventListener("compositionend", () => { composing = false; });
  command.addEventListener("keydown", e => {
    // Enter accepting a Japanese IME candidate is not an instruction to roll.
    if (e.key === "Enter" && (e.isComposing || e.keyCode === 229)) e.preventDefault();
  });
  q("roll-form").addEventListener("submit", async e => {
    e.preventDefault();
    const raw = command.value;
    // Check blank input without normalizing the command passed to upstream Ruby.
    if (fetching || !current || !raw.trim() || composing) return;
    const game = current;
    const refocus = document.activeElement === command || document.activeElement === roll;
    state(true, "ロール中…", {keepInput: true});
    try {
      const result = await engine.roll(game.id, raw);
      if (result !== null && typeof result?.text !== "string") throw new Error("Invalid roll result");
      append(raw, game.name || game.id, result);
      if (result && command.value === raw) command.value = "";
      state(false, "");
    } catch {
      state(false, "ロールに失敗しました。", {error: true});
    } finally {
      if (refocus && document.activeElement === document.body) command.focus({preventScroll: true});
    }
  });
  void start();
}
