const historyLimit = 30;

// UI-only seam; the production entry always injects the real package.
export function mountDemo({createEngine}) {
  const q = id => document.getElementById(id);
  const system = q("system"), command = q("command"), roll = q("roll"), retry = q("retry");
  const list = q("history-list"), help = q("help");
  let engine, current, fetching = true, retryAction = null;
  let composing = false;

  function state(busy, message, {error = false, again = null} = {}) {
    fetching = busy;
    retryAction = again;
    q("busy").hidden = !busy;
    q("status").dataset.error = String(error);
    q("status-text").textContent = message;
    retry.hidden = !again;
    system.disabled = busy || !engine;
    command.disabled = busy || !current;
    roll.disabled = busy || !current;
  }

  function option(id, label) {
    const o = document.createElement("option");
    o.value = id;
    o.textContent = label;
    return o;
  }

  function showHelp(meta) {
    q("help-text").textContent = meta?.help ?? "";
    help.hidden = !meta?.help;
    if (help.hidden) help.open = false;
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
      if (item && info.name && info.name !== id) item.textContent = info.name + " (" + id + ")";
      showHelp(info);
      state(false, (info.name || id) + "：実行できます");
      if (focus) command.focus();
    } catch {
      state(false, "ゲームシステムを読み込めませんでした。再試行するか、別のシステムを選んでください。",
        {error: true, again: () => select(id, {focus: true})});
    }
  }

  async function start() {
    engine = null;
    current = null;
    state(true, "BCDiceを初期化しています…");
    try {
      const candidate = await createEngine();
      const ids = [...candidate.listSystems()];
      if (!ids.length || ids.some(v => typeof v !== "string" || !v) || new Set(ids).size !== ids.length) {
        throw new Error("Invalid system catalog");
      }
      engine = candidate;
      q("version").textContent = typeof engine.version === "string" ? " BCDice " + engine.version : "";
      system.replaceChildren(...ids.map(id => option(id, id)));
      system.value = ids.includes("DiceBot") ? "DiceBot" : ids[0];
      await select(system.value);
    } catch {
      engine = null;
      state(false, "BCDiceを初期化できませんでした。通信状況を確認して再試行してください。",
        {error: true, again: start});
    }
  }

  function updateHistory() {
    const noItems = !list.firstElementChild;
    q("empty").hidden = !noItems;
    q("clear").disabled = noItems;
  }

  function append(commandText, systemName, result) {
    const entry = document.createElement("li");
    const header = document.createElement("div");
    header.className = "roll-display";
    const recall = document.createElement("button");
    recall.type = "button";
    recall.className = "secondary outline";
    recall.textContent = commandText;
    recall.title = "コマンド欄に戻す";
    recall.addEventListener("click", () => {
      if (command.disabled) return;
      command.value = commandText;
      command.focus();
      command.select();
    });
    const meta = document.createElement("span");
    meta.textContent = systemName + (result?.secret ? " · シークレット" : "");
    const msg = document.createElement("p");
    msg.textContent = result?.text ?? "このゲームシステムでは有効なコマンドではありません。";
    header.append(recall, meta);
    entry.append(header, msg);
    list.prepend(entry);
    while (list.children.length > historyLimit) list.lastElementChild.remove();
    updateHistory();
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
    state(true, "ロールしています…");
    try {
      const result = await engine.roll(game.id, raw);
      if (result !== null && typeof result?.text !== "string") throw new Error("Invalid roll result");
      append(raw, game.name || game.id, result);
      if (result && command.value === raw) command.value = "";
      const summary = result?.secret ? "シークレットロールを履歴に追加しました。"
        : result ? "ロール結果を履歴に追加しました。"
        : "認識できないコマンドです。入力か「使えるコマンド」を確認してください。";
      state(false, summary, {error: !result});
    } catch {
      state(false, "ロールに失敗しました。入力はそのままです。もう一度試してください。", {error: true});
    } finally {
      if (refocus && document.activeElement === document.body) command.focus();
    }
  });
  q("clear").addEventListener("click", () => {
    list.replaceChildren();
    updateHistory();
    if (!command.disabled) command.focus();
  });
  updateHistory();
  return start();
}
