/**
 * ui.js
 * -----
 * Thin presentation layer. It owns the DOM and delegates all decisions to the
 * LaptopBot engine (chatbot.js). Responsibilities:
 *   - render bot/user chat bubbles (with a typing indicator for a natural feel)
 *   - render quick-reply option buttons (+ a "Back" button) for each question
 *   - render the confirmation summary and its actions (confirm / edit / restart)
 *   - accept typed input and forward it to the engine
 *   - render the final recommendation cards (with an "Over budget" tag)
 */

(function () {
  const messagesEl = document.getElementById("messages");
  const optionsEl = document.getElementById("options");
  const formEl = document.getElementById("input-form");
  const inputEl = document.getElementById("user-input");
  const restartBtn = document.getElementById("restart-btn");

  let bot;
  let busy = false; // guard against input while the bot is "typing"

  // ---------------- rendering helpers ----------------
  function scrollDown() {
    messagesEl.scrollTop = messagesEl.scrollHeight;
  }

  function addBubble(text, who, isError) {
    const row = document.createElement("div");
    row.className = `row ${who}` + (isError ? " error" : "");

    const avatar = document.createElement("div");
    avatar.className = "mini-avatar";
    avatar.textContent = who === "bot" ? "🤖" : "🧑";

    const bubble = document.createElement("div");
    bubble.className = "bubble";
    bubble.textContent = text;

    row.appendChild(avatar);
    row.appendChild(bubble);
    messagesEl.appendChild(row);
    scrollDown();
  }

  function showTyping() {
    const row = document.createElement("div");
    row.className = "row bot typing";
    row.id = "typing";
    row.innerHTML =
      '<div class="mini-avatar">🤖</div><div class="bubble"><span></span><span></span><span></span></div>';
    messagesEl.appendChild(row);
    scrollDown();
  }
  function hideTyping() {
    const t = document.getElementById("typing");
    if (t) t.remove();
  }

  function clearOptions() {
    optionsEl.innerHTML = "";
  }

  function addOption(label, onClick, variant) {
    const btn = document.createElement("button");
    btn.className = "option-btn" + (variant ? " " + variant : "");
    btn.textContent = label;
    btn.addEventListener("click", onClick);
    optionsEl.appendChild(btn);
    return btn;
  }

  function renderQuestionOptions(question) {
    clearOptions();
    if (!question) return;
    question.options.forEach((opt) => {
      addOption(opt.label, () => handleUserChoice(opt.label, opt.value));
    });
    // A "Back" button whenever there's a previous step to return to.
    if (bot.canGoBack()) {
      addOption("← Back", handleBack, "ghost");
    }
  }

  /**
   * Speak one or more bot lines sequentially, each preceded by a short typing
   * pause, then optionally show the next question's options.
   */
  async function botSay(lines, question) {
    busy = true;
    clearOptions();
    for (const line of lines) {
      showTyping();
      await delay(420 + Math.min(line.length * 11, 650));
      hideTyping();
      addBubble(line, "bot", false);
      await delay(110);
    }
    if (question) {
      showTyping();
      await delay(380);
      hideTyping();
      addBubble(question.text, "bot", false);
      renderQuestionOptions(question);
    }
    busy = false;
  }

  function delay(ms) {
    return new Promise((r) => setTimeout(r, ms));
  }

  // ---------------- confirmation summary ----------------
  async function renderConfirmation(botLines, summary) {
    busy = true;
    clearOptions();
    for (const line of botLines) {
      showTyping();
      await delay(500);
      hideTyping();
      addBubble(line, "bot", false);
    }

    // Summary card listing every choice.
    const row = wrapBotRow();
    const card = document.createElement("div");
    card.className = "summary-card";
    summary.forEach((item) => {
      const line = document.createElement("div");
      line.className = "summary-line";
      line.innerHTML = `<span class="s-label">${escapeHtml(item.label)}</span><span class="s-value">${escapeHtml(item.answer)}</span>`;
      card.appendChild(line);
    });
    row.appendChild(card);
    messagesEl.appendChild(row);
    scrollDown();

    // Actions.
    clearOptions();
    addOption("✅ Looks correct", handleConfirm, "primary");
    addOption("✏️ Change an answer", () => showEditMenu(summary));
    addOption("🔄 Start over", () => start());
    busy = false;
  }

  function showEditMenu(summary) {
    clearOptions();
    addBubble("Which one would you like to change?", "bot", false);
    summary.forEach((item) => {
      addOption(`${item.label}: ${item.answer}`, () => handleEdit(item.key));
    });
    addOption("← Never mind", () => reConfirm(), "ghost");
  }

  async function reConfirm() {
    // Re-show the confirmation without changing anything.
    renderConfirmation(["No problem, here's your summary again:"], bot.buildSummary());
  }

  // ---------------- conflict resolution ----------------
  async function renderConflict(botLines, options) {
    busy = true;
    clearOptions();
    for (const line of botLines) {
      showTyping();
      await delay(520);
      hideTyping();
      addBubble(line, "bot", true); // styled as an error/warning bubble
    }
    clearOptions();
    options.forEach((o) => addOption(o.label, () => handleResolve(o.value, o.label)));
    // Simple escape hatches: step back to change a previous answer, or reset.
    addOption("← Go back", handleBack, "ghost");
    addOption("🔄 Start over", () => start(), "ghost");
    busy = false;
  }

  async function handleResolve(dim, label) {
    if (busy) return;
    addBubble(label, "user", false);
    clearOptions();
    await routeResponse(bot.resolveConflict(dim));
  }

  // ---------------- recommendation rendering ----------------
  async function renderRecommendation(results, note) {
    busy = true;
    clearOptions();

    showTyping();
    await delay(650);
    hideTyping();
    addBubble("Great! Based on your answers, here's what I recommend:", "bot", false);

    if (note) {
      const row = wrapBotRow();
      const n = document.createElement("div");
      n.className = "rec-note";
      n.textContent = "⚖️ " + note;
      row.appendChild(n);
      messagesEl.appendChild(row);
    }

    results.forEach((res, idx) => {
      const row = wrapBotRow();
      row.appendChild(buildCard(res, idx));
      messagesEl.appendChild(row);
      scrollDown();
    });

    showTyping();
    await delay(450);
    hideTyping();
    addBubble("Want to explore other options? Use Restart up top, or tap below.", "bot", false);
    clearOptions();
    addOption("🔄 Start over", () => start(), "primary");
    busy = false;
  }

  function wrapBotRow() {
    const row = document.createElement("div");
    row.className = "row bot";
    row.style.maxWidth = "92%";
    return row;
  }

  function buildCard(res, idx) {
    const { laptop, reasons, overBudget, overBudgetBy, osMismatch, osWanted } = res;
    const flagged = overBudget || osMismatch;
    const card = document.createElement("div");
    // A top pick only if it isn't flagged (over budget / wrong OS).
    card.className = "rec-card" + (idx === 0 && !flagged ? " top" : "") + (flagged ? " over" : "");

    if (idx === 0 && !flagged) {
      const badge = document.createElement("span");
      badge.className = "rec-badge";
      badge.textContent = "★ Best match";
      card.appendChild(badge);
    }
    if (osMismatch) {
      const badge = document.createElement("span");
      badge.className = "rec-badge over";
      badge.textContent = `⚠ Runs ${osLabel(laptop.os)} (you wanted ${osLabel(osWanted)})`;
      card.appendChild(badge);
    }
    if (overBudget) {
      const badge = document.createElement("span");
      badge.className = "rec-badge over";
      badge.textContent = `⚠ Over budget${overBudgetBy ? " (~$" + overBudgetBy + " over)" : ""}`;
      card.appendChild(badge);
    }

    const title = document.createElement("div");
    title.className = "rec-title";
    title.innerHTML = `<span class="name">${escapeHtml(laptop.name)}</span><span class="price">~$${laptop.price}</span>`;
    card.appendChild(title);

    const blurb = document.createElement("p");
    blurb.className = "rec-blurb";
    blurb.textContent = laptop.blurb;
    card.appendChild(blurb);

    if (reasons && reasons.length) {
      const ul = document.createElement("ul");
      ul.className = "rec-reasons";
      [...new Set(reasons)].slice(0, 5).forEach((r) => {
        const li = document.createElement("li");
        li.textContent = "✓ " + r;
        ul.appendChild(li);
      });
      card.appendChild(ul);
    }
    return card;
  }

  function escapeHtml(s) {
    return String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  }

  function osLabel(os) {
    return { windows: "Windows", macos: "macOS", linux: "Linux" }[os] || os;
  }

  // ---------------- input handling ----------------
  async function handleUserChoice(displayText, value) {
    if (busy) return;
    addBubble(displayText, "user", false);
    clearOptions();
    await routeResponse(bot.answer(value, /* fromButton */ true));
  }

  async function handleTypedInput(text) {
    if (busy) return;
    const trimmed = text.trim();
    if (!trimmed) return;
    if (bot.phase !== "asking") return; // ignore typing during confirmation/results
    addBubble(trimmed, "user", false);
    clearOptions();
    await routeResponse(bot.answer(trimmed, /* fromButton */ false));
  }

  async function handleBack() {
    if (busy) return;
    addBubble("← Back", "user", false);
    clearOptions();
    await routeResponse(bot.back());
  }

  async function handleEdit(key) {
    if (busy) return;
    clearOptions();
    await routeResponse(bot.goBackTo(key));
  }

  async function handleConfirm() {
    if (busy) return;
    addBubble("✅ Looks correct", "user", false);
    clearOptions();
    await routeResponse(bot.confirm());
  }

  /** Route the engine's response to the right renderer. */
  async function routeResponse(res) {
    if (res.confirm) {
      await renderConfirmation(res.botLines || [], res.summary);
      return;
    }
    if (res.conflict) {
      await renderConflict(res.botLines || [], res.options);
      return;
    }
    if (res.recommendation) {
      await renderRecommendation(res.recommendation, res.note);
      return;
    }
    // error (invalid input) and normal question both render via botSay
    await botSay(res.botLines || [], res.question);
  }

  // ---------------- lifecycle ----------------
  async function start() {
    messagesEl.innerHTML = "";
    clearOptions();
    inputEl.value = "";
    bot = new LaptopBot();
    const res = bot.begin();
    await botSay(res.botLines, res.question);
  }

  formEl.addEventListener("submit", (e) => {
    e.preventDefault();
    const text = inputEl.value;
    inputEl.value = "";
    handleTypedInput(text);
  });

  restartBtn.addEventListener("click", start);

  // go!
  start();
})();
