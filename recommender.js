/**
 * recommender.js
 * --------------
 * A transparent, weighted scoring engine that turns the customer's collected
 * answers into a ranked list of laptop recommendations.
 *
 * Design goals:
 *   - Deterministic and explainable: every point awarded is tied to a human
 *     readable reason so the chatbot can justify its pick ("why this laptop").
 *   - Soft matching: size/battery are scored (not hard filtered) so the customer
 *     always gets a best-effort answer instead of an empty result.
 *   - Budget is treated as a firm ceiling: anything over the customer's budget is
 *     pushed to the bottom of the list and flagged with an "Over budget" tag.
 */

// How strongly each criterion influences the final score.
const WEIGHTS = {
  useCase: 40,       // matching the primary use is the most important signal
  os: 18,            // dev branch: preferred OS
  gpu: 22,           // dev/gaming: hardware intensity / performance level
  refreshRate: 14,   // gaming: refresh rate
  webcam: 12,        // office: 1080p webcam
  formFactor: 12,    // casual: traditional vs touchscreen
  displayType: 12,   // office: standard vs high-res/eye-comfort
  size: 16,          // convergence: preferred size (adjacent sizes get partial credit)
  battery: 16,       // convergence: battery life
  budget: 26,        // convergence: staying within budget (in-budget bonus)
};

// Big penalty that guarantees over-budget laptops rank below every in-budget one.
const OVER_BUDGET_PENALTY = 1000;
// Similar penalty so a laptop with the wrong OS only appears as a last-resort,
// clearly-warned alternative (dev branch only, where OS was asked).
const OS_MISMATCH_PENALTY = 900;

// Upper price limit for each budget bucket.
const BUDGET_CEILING = { low: 700, mid: 1300, high: Infinity };

const SIZE_ORDER = { small: 0, medium: 1, large: 2 };
const BATTERY_ORDER = { short: 0, medium: 1, long: 2 };

/**
 * Score a single laptop against the customer's answers.
 * @returns {{ score:number, reasons:string[], overBudget:boolean, overBudgetBy:number }}
 */
function scoreLaptop(laptop, a) {
  let score = 0;
  const reasons = [];
  let overBudget = false;
  let overBudgetBy = 0;
  let osMismatch = false;

  // --- Primary use (top-level router) ---
  // We still use this to RANK laptops toward the chosen use, but we don't add a
  // "great for browsing/dev" chip: real spec sheets don't carry such labels, and
  // the concrete reasons below (GPU, refresh, webcam, etc.) convey suitability.
  if (a.use && laptop.useCases.includes(a.use)) {
    score += WEIGHTS.useCase;
  }

  // --- Casual: form factor ---
  if (a.use === "casual" && a.formFactor) {
    if (laptop.formFactor === a.formFactor) {
      score += WEIGHTS.formFactor;
      // Only the touchscreen is a notable feature; a regular laptop isn't a "perk".
      if (a.formFactor === "touchscreen") reasons.push("touchscreen that folds flat");
    }
  }

  // --- Dev: OS + hardware intensity ---
  if (a.use === "dev") {
    if (a.os) {
      if (laptop.os === a.os) {
        score += WEIGHTS.os;
        reasons.push(`runs ${labelForOs(a.os)}`);
      } else {
        // Wrong OS: heavily penalize so it only surfaces as a warned last resort.
        osMismatch = true;
        score -= OS_MISMATCH_PENALTY;
      }
    }
    if (a.hardware) {
      const target = hardwareToGpu(a.hardware);
      score += gpuCloseness(laptop.gpu, target) * WEIGHTS.gpu;
      if (laptop.gpu === target) reasons.push(labelForGpu(target));
    }
  }

  // --- Gaming: performance level + refresh rate ---
  if (a.use === "gaming") {
    if (a.performance) {
      const target = performanceToGpu(a.performance);
      score += gpuCloseness(laptop.gpu, target) * WEIGHTS.gpu;
      if (laptop.gpu === target) reasons.push(labelForGpu(target));
    }
    if (a.refresh) {
      const target = Number(a.refresh);
      if (laptop.refreshRate >= target) {
        score += WEIGHTS.refreshRate;
        // 60Hz is the baseline on every laptop, so it's not a selling point.
        if (laptop.refreshRate > 60) reasons.push(`${laptop.refreshRate}Hz display`);
      } else {
        score += WEIGHTS.refreshRate * 0.4; // partial credit for being close
      }
    }
  }

  // --- Office: webcam + display type ---
  if (a.use === "office") {
    if (a.webcam === "yes" && laptop.webcam1080p) {
      score += WEIGHTS.webcam;
      reasons.push("sharp 1080p webcam for calls");
    }
    if (a.display && laptop.displayType === a.display) {
      score += WEIGHTS.displayType;
      // Only the high-res panel is a differentiator; a standard panel isn't a "perk".
      if (a.display === "high-res") reasons.push("high-res eye-comfort screen");
    }
  }

  // --- Convergence: size (adjacent sizes earn partial credit) ---
  // Reason shows the actual screen size in inches instead of a vague bucket.
  if (a.size) {
    const dist = Math.abs(SIZE_ORDER[laptop.size] - SIZE_ORDER[a.size]);
    if (dist === 0) {
      score += WEIGHTS.size;
      reasons.push(`${laptop.screenInches}" screen`);
    } else if (dist === 1) {
      score += WEIGHTS.size * 0.4;
    }
  }

  // --- Convergence: battery (meeting or exceeding the need is good) ---
  // Reason shows the actual battery life in hours (e.g. "18h battery life").
  if (a.battery) {
    const have = BATTERY_ORDER[laptop.battery];
    const want = BATTERY_ORDER[a.battery];
    if (have >= want) {
      score += WEIGHTS.battery;
      reasons.push(`${laptop.batteryHours}h battery life`);
    } else {
      score += WEIGHTS.battery * 0.3;
    }
  }

  // --- Convergence: budget ---
  // No positive "fits your budget" chip (it felt like noise). Instead we only
  // flag the negative case: anything above the chosen budget ceiling is pushed
  // to the bottom and tagged so the customer clearly sees it's a stretch.
  if (a.budget) {
    const ceiling = BUDGET_CEILING[a.budget];
    if (laptop.price > ceiling) {
      overBudget = true;
      overBudgetBy = laptop.price - ceiling;
      score -= OVER_BUDGET_PENALTY;
    } else {
      score += WEIGHTS.budget; // rewarded quietly, no chip
    }
  }

  return { score, reasons, overBudget, overBudgetBy, osMismatch };
}

/**
 * Rank the whole catalog and return the top matches. Over-budget laptops
 * naturally sort to the bottom because of the large penalty.
 * @param {object} answers  collected answers
 * @param {number} topN     number of results to return
 */
function recommend(answers, topN = 3) {
  const scored = LAPTOPS.map((laptop) => {
    const { score, reasons, overBudget, overBudgetBy, osMismatch } = scoreLaptop(laptop, answers);
    return { laptop, score, reasons, overBudget, overBudgetBy, osMismatch, osWanted: answers.os };
  }).sort((x, y) => y.score - x.score);

  // Prefer "clean" matches (in budget, right OS). Only if we still have room do
  // we append a SINGLE best warned alternative, so the customer isn't shown a
  // list full of caveats.
  const clean = scored.filter((r) => !r.overBudget && !r.osMismatch);
  const flagged = scored.filter((r) => r.overBudget || r.osMismatch);
  const result = clean.slice(0, topN);
  if (result.length < topN && flagged.length) result.push(flagged[0]);
  return result.slice(0, topN);
}

// ---------------- helpers ----------------
function hardwareToGpu(h) {
  return { light: "integrated", "mid-gpu": "mid", "max-gpu": "max" }[h] || "integrated";
}
function performanceToGpu(p) {
  return { light: "integrated", mainstream: "mid", hardcore: "max" }[p] || "mid";
}
function gpuCloseness(have, want) {
  const order = { integrated: 0, mid: 1, max: 2 };
  const dist = Math.abs(order[have] - order[want]);
  return dist === 0 ? 1 : dist === 1 ? 0.5 : 0.1;
}
function labelForOs(o) {
  return { windows: "Windows", macos: "macOS", linux: "Linux" }[o] || o;
}
function labelForGpu(g) {
  return { integrated: "integrated graphics", mid: "dedicated GPU (mid-range)", max: "high-end dedicated GPU" }[g] || g;
}

if (typeof module !== "undefined" && module.exports) {
  module.exports = { recommend, scoreLaptop, WEIGHTS, BUDGET_CEILING };
}
