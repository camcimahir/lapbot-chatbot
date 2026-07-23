/**
 * chatbot.js
 * ----------
 * The conversation flow engine. It is a small state machine that mirrors the
 * decision tree in the design flowchart:
 *
 *   Q1 (primary use) --> branch questions --> convergence questions
 *                     --> logic/validation check --> confirmation --> recommendation
 *
 * The engine is UI-agnostic: it takes user input and returns a plain
 * description of what to render. index.html/ui.js wire it into the chat UI.
 *
 * The question plan is computed *declaratively* from the current answers (see
 * `planQuestions`), which makes back-navigation and single-answer editing easy
 * and robust.
 *
 * Two forms of error handling are implemented (see flowchart edge cases):
 *   1. Invalid / unrecognized input  -> friendly "please pick a valid option" fallback.
 *   2. Impossible combination of requirements (CONFLICT) -> at the validation
 *      step we hard-filter the catalog; if NO product satisfies every hard
 *      constraint, we tell the customer their choices conflict and offer the
 *      specific relaxations (increase budget / ease performance / shorter
 *      battery / flexible size) that would actually unlock a match.
 */

// ----------------------------- Question definitions -----------------------------
// `short` is a compact label used in the confirmation summary.
// Each option carries `keywords` so free-typed answers can be matched loosely.
const QUESTIONS = {
  use: {
    key: "use",
    short: "Primary use",
    text: "What will you mainly use the laptop for?",
    options: [
      { value: "casual", label: "Casual browsing", keywords: ["casual", "browse", "browsing", "web", "netflix", "youtube", "internet", "home"] },
      { value: "dev", label: "Software development", keywords: ["dev", "develop", "development", "coding", "code", "programming", "programmer", "engineer", "software"] },
      { value: "gaming", label: "Gaming", keywords: ["gaming", "game", "games", "gamer", "play"] },
      { value: "office", label: "Office / work", keywords: ["office", "work", "business", "meetings", "productivity", "excel", "documents"] },
    ],
  },

  // Casual branch
  formFactor: {
    key: "formFactor",
    short: "Form factor",
    text: "Do you prefer a regular laptop, or a touchscreen that folds flat (so you can use it like a tablet)?",
    options: [
      { value: "traditional", label: "Regular laptop", keywords: ["traditional", "regular", "normal", "standard", "clamshell", "laptop"] },
      { value: "touchscreen", label: "Touchscreen (folds flat)", keywords: ["touch", "touchscreen", "touch screen", "fold", "flip", "tablet", "convertible", "2-in-1", "2 in 1", "bend"] },
    ],
  },

  // Dev branch
  os: {
    key: "os",
    short: "Operating system",
    text: "Which operating system do you prefer?",
    options: [
      { value: "windows", label: "Windows", keywords: ["windows", "win", "microsoft"] },
      { value: "macos", label: "macOS", keywords: ["macos", "mac", "apple", "osx", "os x", "macbook"] },
      { value: "linux", label: "Linux", keywords: ["linux", "ubuntu", "fedora", "debian", "arch"] },
    ],
  },
  hardware: {
    key: "hardware",
    short: "Hardware intensity",
    text: "How hardware-intensive is your work?",
    options: [
      { value: "light", label: "Light (web/backend)", keywords: ["light", "basic", "web", "backend", "simple"] },
      { value: "mid-gpu", label: "Mid GPU (some ML/graphics)", keywords: ["mid", "medium", "mid-gpu", "moderate", "some"] },
      { value: "max-gpu", label: "Max GPU (heavy ML/builds)", keywords: ["max", "max-gpu", "heavy", "intensive", "ml", "machine learning", "compile", "builds"] },
    ],
  },

  // Gaming branch
  performance: {
    key: "performance",
    short: "Performance level",
    text: "What level of gaming performance do you need?",
    options: [
      { value: "light", label: "Light (casual titles)", keywords: ["light", "casual", "indie", "esports lite"] },
      { value: "mainstream", label: "Mainstream (AAA at 1080p)", keywords: ["mainstream", "medium", "aaa", "normal", "mid"] },
      { value: "hardcore", label: "Hardcore (max settings)", keywords: ["hardcore", "high", "ultra", "max", "competitive", "enthusiast"] },
    ],
  },
  refresh: {
    key: "refresh",
    short: "Refresh rate",
    text: "What display refresh rate would you like?",
    options: [
      { value: "60", label: "60Hz", keywords: ["60", "60hz", "standard"] },
      { value: "120", label: "120Hz+", keywords: ["120", "120hz", "144", "144hz", "high"] },
      { value: "240", label: "240Hz+", keywords: ["240", "240hz", "fastest", "competitive"] },
    ],
  },

  // Office branch
  webcam: {
    key: "webcam",
    short: "1080p webcam",
    text: "Do you need a high-quality 1080p webcam for video calls?",
    options: [
      { value: "yes", label: "Yes, I take a lot of calls", keywords: ["yes", "yeah", "yep", "sure", "need", "calls", "meetings", "zoom"] },
      { value: "no", label: "No, not important", keywords: ["no", "nope", "nah", "not", "don't"] },
    ],
  },
  display: {
    key: "display",
    short: "Display type",
    text: "What kind of display do you prefer?",
    options: [
      { value: "standard", label: "Standard display", keywords: ["standard", "normal", "basic", "regular"] },
      { value: "high-res", label: "High-res / eye-comfort", keywords: ["high-res", "high res", "hires", "retina", "eye comfort", "eye-comfort", "sharp", "premium"] },
    ],
  },

  // Convergence (shared by every branch)
  size: {
    key: "size",
    short: "Screen size",
    text: "What screen size do you prefer?",
    options: [
      { value: "small", label: "Small (~13\")", keywords: ["small", "13", "compact", "portable", "light"] },
      { value: "medium", label: "Medium (~14-15\")", keywords: ["medium", "14", "15", "mid", "balanced"] },
      { value: "large", label: "Large (~16-17\")", keywords: ["large", "16", "17", "big", "desktop replacement"] },
    ],
  },
  battery: {
    key: "battery",
    short: "Battery life",
    text: "How much battery life do you need?",
    options: [
      { value: "short", label: "Short (mostly plugged in)", keywords: ["short", "plugged", "desk", "low", "little"] },
      { value: "medium", label: "Medium (a few hours)", keywords: ["medium", "some", "moderate", "few hours"] },
      { value: "long", label: "Long (all day)", keywords: ["long", "all day", "all-day", "max", "travel", "unplugged"] },
    ],
  },
  budget: {
    key: "budget",
    short: "Budget",
    text: "What is your budget?",
    options: [
      { value: "low", label: "Low (under $700)", keywords: ["low", "cheap", "budget", "affordable", "700", "under 700"] },
      { value: "mid", label: "Mid ($700-$1300)", keywords: ["mid", "medium", "moderate", "1000", "1300"] },
      { value: "high", label: "High ($1300+)", keywords: ["high", "premium", "expensive", "no limit", "1300", "2000"] },
    ],
  },
};

// Which questions each branch adds after Q1.
const BRANCH_QUESTIONS = {
  casual: ["formFactor"],
  dev: ["os", "hardware"],
  gaming: ["performance", "refresh"],
  office: ["webcam", "display"],
};

// Questions every customer answers after the branch (the convergence node).
const CONVERGENCE_QUESTIONS = ["size", "battery", "budget"];

// Compute the ordered list of question keys for the current answers.
function planQuestions(answers) {
  const plan = ["use"];
  if (answers.use && BRANCH_QUESTIONS[answers.use]) {
    plan.push(...BRANCH_QUESTIONS[answers.use], ...CONVERGENCE_QUESTIONS);
  }
  return plan;
}

// ============================================================================
//  Conflict analysis (the "Logic & Validation Check")
//  ---------------------------------------------------------------------------
//  We hard-filter the catalog against the customer's HARD constraints. If no
//  laptop satisfies all of them, the requirements are impossible to fulfil, so
//  we compute which single relaxation (budget / performance / battery / size)
//  actually reduces the number of violations, and offer only those.
// ============================================================================

const GPU_ORDER = { integrated: 0, mid: 1, max: 2 };
const SIZE_ORDER_C = { small: 0, medium: 1, large: 2 };
const BAT_ORDER = { short: 0, medium: 1, long: 2 };
const BUDGET_CEILING_C = { low: 700, mid: 1300, high: Infinity };

/** The minimum GPU tier implied by the answers (dev hardware or gaming perf). */
function requiredGpuTier(a) {
  if (a.use === "dev" && a.hardware) return { light: 0, "mid-gpu": 1, "max-gpu": 2 }[a.hardware];
  if (a.use === "gaming" && a.performance) return { light: 0, mainstream: 1, hardcore: 2 }[a.performance];
  return null;
}

/** List the HARD constraints a given laptop violates for these answers. */
function laptopViolations(laptop, a) {
  const v = new Set();
  if (a.budget && laptop.price > BUDGET_CEILING_C[a.budget]) v.add("budget");
  const rg = requiredGpuTier(a);
  if (rg !== null && GPU_ORDER[laptop.gpu] < rg) v.add("performance");
  if (a.battery && BAT_ORDER[laptop.battery] < BAT_ORDER[a.battery]) v.add("battery");
  if (!a.sizeFlexible && a.size && laptop.size !== a.size) v.add("size");
  return [...v];
}

/** Pool of laptops that can serve the chosen primary use (use is non-negotiable). */
function usePool(a) {
  const pool = LAPTOPS.filter((l) => !a.use || l.useCases.includes(a.use));
  return pool.length ? pool : LAPTOPS;
}

/** Fewest hard-constraint violations achievable by any in-pool laptop. */
function minViolations(a) {
  return Math.min(...usePool(a).map((l) => laptopViolations(l, a).length));
}

/**
 * Return the minimally-relaxed answers for a single dimension that reduces the
 * violation count, or null if relaxing that dimension can't help.
 * (We step just far enough to make progress, rather than over-relaxing.)
 */
function relaxDimension(dim, a) {
  const base = minViolations(a);
  const steps = [];

  if (dim === "budget") {
    const order = ["low", "mid", "high"];
    order.slice(order.indexOf(a.budget) + 1).forEach((b) => steps.push({ ...a, budget: b }));
  } else if (dim === "battery") {
    const order = ["long", "medium", "short"];
    order.slice(order.indexOf(a.battery) + 1).forEach((b) => steps.push({ ...a, battery: b }));
  } else if (dim === "size") {
    if (!a.sizeFlexible && a.size) steps.push({ ...a, sizeFlexible: true });
  } else if (dim === "performance") {
    const hw = ["light", "mid-gpu", "max-gpu"];
    const pf = ["light", "mainstream", "hardcore"];
    let cur = { ...a };
    while ((cur.hardware && cur.hardware !== "light") || (cur.performance && cur.performance !== "light")) {
      cur = { ...cur };
      if (cur.hardware && cur.hardware !== "light") cur.hardware = hw[hw.indexOf(cur.hardware) - 1];
      if (cur.performance && cur.performance !== "light") cur.performance = pf[pf.indexOf(cur.performance) - 1];
      steps.push({ ...cur });
    }
  }

  for (const s of steps) if (minViolations(s) < base) return s;
  return null;
}

const RELAX_LABELS = {
  budget: "💰 Increase my budget",
  performance: "⚙️ Ease the performance needs",
  battery: "🔋 Accept shorter battery life",
  size: "📐 Be flexible on screen size",
};

/**
 * Analyze the current answers. Returns null if a matching product exists, or a
 * conflict descriptor listing the relaxations that would help.
 */
function analyzeConflict(a) {
  if (minViolations(a) === 0) return null; // a product exists -> no conflict
  const options = [];
  ["budget", "performance", "battery", "size"].forEach((dim) => {
    if (relaxDimension(dim, a)) options.push({ value: dim, label: RELAX_LABELS[dim] });
  });
  return { options };
}

// ----------------------------- The engine -----------------------------
class LaptopBot {
  constructor() {
    this.answers = {};
    this.current = null;      // the question awaiting an answer
    this.phase = "asking";    // 'asking' | 'confirming' | 'resolving' | 'done'
    this.adjustments = [];    // human-readable notes about auto-relaxations
  }

  /** Kick off the conversation. */
  begin() {
    this.answers = {};
    this.adjustments = [];
    this.phase = "asking";
    return {
      botLines: [
        "Hi! I'm LapBot, your laptop-shopping assistant.",
        "I'll ask a few quick questions, show you a summary, and then recommend the best match. You can go back and change any answer at any time.",
      ],
      question: this._syncCurrent(),
    };
  }

  /**
   * Process a user response to the current question.
   * @param {string} raw        the raw user input (typed text or a button value)
   * @param {boolean} fromButton true if it came from an option button (already valid)
   */
  answer(raw, fromButton = false) {
    if (this.phase !== "asking" || !this.current) return { botLines: [], question: null };

    const q = this.current;
    const match = fromButton
      ? q.options.find((o) => o.value === raw)
      : this._matchInput(q, raw);

    // ---- Error handling #1: invalid / unrecognized input ----
    if (!match) {
      return {
        error: true,
        botLines: [
          "Sorry, I didn't quite catch that. \uD83E\uDD14",
          "Please pick one of the options below (or type something close to it).",
        ],
        question: q, // re-ask the same question
      };
    }

    this.answers[q.key] = match.value;
    const next = this._syncCurrent();
    if (next) return { botLines: [], question: next };

    return this._toConfirmation();
  }

  /** Whether there is a previous step to go back to from the current question. */
  canGoBack() {
    if (this.phase !== "asking") return false;
    return this._answeredInOrder().length > 0;
  }

  /** Step back to (and re-ask) the most recently answered question. */
  back() {
    const answered = this._answeredInOrder();
    const last = answered[answered.length - 1];
    if (last) delete this.answers[last];
    // Drop any relaxations applied during conflict resolution so retries are clean.
    delete this.answers.sizeFlexible;
    this.adjustments = [];
    this.phase = "asking";
    return { botLines: [], question: this._syncCurrent() };
  }

  /** Jump back to a specific step to edit it (from the confirmation summary). */
  goBackTo(key) {
    if (key === "use") {
      this.answers = {};
    } else {
      delete this.answers[key];
    }
    this.adjustments = [];
    this.phase = "asking";
    return { botLines: [], question: this._syncCurrent() };
  }

  /** The list of answered questions (for the confirmation summary / edit menu). */
  buildSummary() {
    return planQuestions(this.answers)
      .filter((k) => this.answers[k] !== undefined)
      .map((k) => {
        const q = QUESTIONS[k];
        const opt = q.options.find((o) => o.value === this.answers[k]);
        return { key: k, label: q.short, answer: opt ? opt.label : this.answers[k] };
      });
  }

  /**
   * Customer confirmed the summary -> run the validation check. If the choices
   * are impossible, return a conflict prompt; otherwise recommend.
   */
  confirm() {
    const conflict = analyzeConflict(this.answers);
    if (conflict) return this._conflictResponse(conflict);
    return this._recommend();
  }

  /**
   * Apply one relaxation the customer picked, then re-validate. Either surfaces
   * the next conflict (if any remain) or produces the final recommendation.
   */
  resolveConflict(dim) {
    const relaxed = relaxDimension(dim, this.answers);
    if (relaxed) {
      this._recordAdjustment(this.answers, relaxed);
      this.answers = relaxed;
    }
    const conflict = analyzeConflict(this.answers);
    if (conflict) return this._conflictResponse(conflict);
    return this._recommend();
  }

  // ----------------------------- internals -----------------------------

  _recommend() {
    this.phase = "done";
    const note = this.adjustments.length
      ? "To find a match, I " + joinList(this.adjustments) + "."
      : null;
    return { botLines: [], question: null, recommendation: recommend(this.answers, 3), note };
  }

  _conflictResponse(conflict) {
    this.phase = "resolving";
    return {
      conflict: true,
      botLines: [
        "\u26A0\uFE0F Some of the options you selected are conflicting. I couldn't find a laptop that matches all of them.",
        "Which would you like to adjust so I can find you a match?",
      ],
      options: conflict.options,
    };
  }

  /** Record a friendly description of what changed between two answer states. */
  _recordAdjustment(before, after) {
    if (before.budget !== after.budget) {
      this.adjustments.push(`increased your budget to ${optLabel("budget", after.budget)}`);
    }
    if (before.battery !== after.battery) {
      this.adjustments.push(`reduced the battery requirement to ${optLabel("battery", after.battery)}`);
    }
    if (before.hardware !== after.hardware || before.performance !== after.performance) {
      this.adjustments.push("eased the performance requirements");
    }
    if (!before.sizeFlexible && after.sizeFlexible) {
      this.adjustments.push("opened up the screen size");
    }
  }

  _syncCurrent() {
    const plan = planQuestions(this.answers);
    const key = plan.find((k) => this.answers[k] === undefined);
    this.current = key ? QUESTIONS[key] : null;
    return this.current;
  }

  _answeredInOrder() {
    return planQuestions(this.answers).filter((k) => this.answers[k] !== undefined);
  }

  _toConfirmation() {
    this.phase = "confirming";
    return {
      confirm: true,
      botLines: ["Here's what I've got so far. Does this look right?"],
      summary: this.buildSummary(),
    };
  }

  /** Fuzzy-match free-typed input to one of the current question's options. */
  _matchInput(q, raw) {
    if (!raw) return null;
    const text = raw.toLowerCase().trim();
    if (!text) return null;
    for (const o of q.options) {
      if (text === o.value.toLowerCase() || text === o.label.toLowerCase()) return o;
    }
    let best = null;
    let bestLen = 0;
    for (const o of q.options) {
      for (const kw of o.keywords) {
        if (text.includes(kw) && kw.length > bestLen) {
          best = o;
          bestLen = kw.length;
        }
      }
    }
    return best;
  }
}

// ----------------------------- small helpers -----------------------------
function optLabel(questionKey, value) {
  const q = QUESTIONS[questionKey];
  const opt = q && q.options.find((o) => o.value === value);
  return opt ? opt.label : value;
}
function joinList(arr) {
  if (arr.length === 1) return arr[0];
  return arr.slice(0, -1).join(", ") + " and " + arr[arr.length - 1];
}

if (typeof module !== "undefined" && module.exports) {
  module.exports = { LaptopBot, QUESTIONS, planQuestions, analyzeConflict, laptopViolations, minViolations };
}
