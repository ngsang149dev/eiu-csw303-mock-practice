(function (root) {
  "use strict";

  const STORAGE_KEY = "csw303_mock_practice_v1";
  const LETTERS = ["A", "B", "C", "D"];
  const MOCK_META = [
    { mock: 1, count: 49, topic: "Code Management (Git)" },
    { mock: 2, count: 53, topic: "Testing & DevOps" },
    { mock: 3, count: 22, topic: "Reliable Programming" },
    { mock: 4, count: 70, topic: "Microservices & Architecture" },
    { mock: 5, count: 36, topic: "Requirements Engineering" },
    { mock: 6, count: 64, topic: "Software Process Models" },
    { mock: 7, count: 20, topic: "Features, Scenarios & Stories" },
  ];

  function shuffle(arr, rng) {
    const copy = arr.slice();
    const rand = rng || Math.random;
    for (let i = copy.length - 1; i > 0; i--) {
      const j = Math.floor(rand() * (i + 1));
      const tmp = copy[i];
      copy[i] = copy[j];
      copy[j] = tmp;
    }
    return copy;
  }

  function formatDuration(sec) {
    const s = Math.max(0, Math.floor(sec));
    const m = Math.floor(s / 60);
    const r = s % 60;
    return String(m).padStart(2, "0") + ":" + String(r).padStart(2, "0");
  }

  function escapeHtml(str) {
    return String(str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function buildSessionItems(questions, config, rng) {
    const rand = rng || Math.random;
    let pool = questions.filter((q) => config.mocks.includes(q.mock));
    if (config.dedup) {
      pool = pool.filter((q) => !q.isDuplicate);
    }
    if (config.onlyIds && config.onlyIds.length > 0) {
      const idSet = new Set(config.onlyIds);
      pool = questions.filter((q) => idSet.has(q.id));
    }

    const shuffledPool = shuffle(pool, rand);
    const limit = config.count === "all" ? shuffledPool.length : Math.min(Number(config.count) || shuffledPool.length, shuffledPool.length);
    const chosen = shuffledPool.slice(0, limit);
    const mixedFormats = ["mcq", "tf", "recall"];

    return chosen.map((q) => {
      const format = config.style === "mixed"
        ? mixedFormats[Math.floor(rand() * mixedFormats.length)]
        : config.style;

      const optOrder = config.shuffleOptions ? shuffle([0, 1, 2, 3], rand) : [0, 1, 2, 3];
      const displayOptions = optOrder.map((origIdx) => ({
        origIdx,
        text: q.options[origIdx].text,
        html: q.options[origIdx].html,
      }));
      const correctDisplayIdx = displayOptions.findIndex((o) => o.origIdx === q.correctIndex);

      let tf = null;
      if (format === "tf") {
        const isTrueStatement = rand() < 0.5;
        let proposedOrigIdx = q.correctIndex;
        if (!isTrueStatement) {
          const distractors = [0, 1, 2, 3].filter((idx) => idx !== q.correctIndex);
          proposedOrigIdx = distractors[Math.floor(rand() * distractors.length)];
        }
        tf = {
          proposedOrigIdx,
          proposedHtml: q.options[proposedOrigIdx].html,
          proposedText: q.options[proposedOrigIdx].text,
          expectedBool: isTrueStatement,
        };
      }

      return {
        q,
        format,
        displayOptions,
        correctDisplayIdx,
        tf,
        answer: null, // mcq: 0..3; tf: true/false; recall: true/false
        recallNote: "",
        recallRevealed: false,
        recallHintedMcq: false,
        flagged: false,
      };
    });
  }

  function isItemCorrect(item) {
    if (item.answer === null) return null;
    if (item.format === "mcq" || item.recallHintedMcq) {
      return item.answer === item.correctDisplayIdx;
    }
    if (item.format === "tf") {
      return item.answer === item.tf.expectedBool;
    }
    if (item.format === "recall") {
      return item.answer === true;
    }
    return false;
  }

  function gradeSession(items) {
    let correct = 0;
    let answered = 0;
    let skipped = 0;
    const byMock = {};

    for (const item of items) {
      const m = item.q.mock;
      if (!byMock[m]) {
        byMock[m] = { mock: m, topic: item.q.mockTopic, total: 0, correct: 0 };
      }
      byMock[m].total += 1;
      const res = isItemCorrect(item);
      if (res === null) {
        skipped += 1;
      } else {
        answered += 1;
        if (res === true) {
          correct += 1;
          byMock[m].correct += 1;
        }
      }
    }

    const total = items.length;
    const pct = total > 0 ? Math.round((correct / total) * 100) : 0;
    const score10 = total > 0 ? Number(((correct / total) * 10).toFixed(2)) : 0;
    const breakdown = Object.values(byMock).sort((a, b) => a.mock - b.mock);
    const wrongIds = items.filter((it) => isItemCorrect(it) !== true).map((it) => it.q.id);

    return { total, correct, answered, skipped, pct, score10, breakdown, wrongIds };
  }

  // Export pure helpers for Node self-check tests
  if (typeof module !== "undefined" && module.exports) {
    module.exports = { shuffle, buildSessionItems, isItemCorrect, gradeSession, formatDuration };
    return;
  }

  // Browser App
  const ALL_QUESTIONS = root.CSW303_QUESTIONS || [];

  const state = {
    view: "setup",
    config: {
      mocks: [1, 2, 3, 4, 5, 6, 7],
      dedup: false,
      shuffleOptions: true,
      style: "mcq",
      mode: "practice",
      count: 40,
      onlyIds: null,
    },
    items: [],
    current: 0,
    startedAt: 0,
    elapsedSec: 0,
    timerId: null,
    submitted: false,
    reviewFilter: "all",
    history: loadHistory(),
  };

  function loadHistory() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return { sessions: 0, wrongIds: [], lastScore: null };
      const parsed = JSON.parse(raw);
      return {
        sessions: Number(parsed.sessions) || 0,
        wrongIds: Array.isArray(parsed.wrongIds) ? parsed.wrongIds : [],
        lastScore: parsed.lastScore || null,
      };
    } catch (_) {
      return { sessions: 0, wrongIds: [], lastScore: null };
    }
  }

  function saveHistory() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state.history));
    } catch (_) {
      // Ignore storage quota / private mode failures
    }
  }

  const $ = (id) => document.getElementById(id);

  function showView(name) {
    state.view = name;
    $("view-setup").classList.toggle("hidden", name !== "setup");
    $("view-quiz").classList.toggle("hidden", name !== "quiz");
    $("view-result").classList.toggle("hidden", name !== "result");
    $("quiz-topbar").classList.toggle("hidden", name !== "quiz");
    window.scrollTo({ top: 0, behavior: "instant" });
  }

  function getFilteredPoolSize() {
    let pool = ALL_QUESTIONS.filter((q) => state.config.mocks.includes(q.mock));
    if (state.config.dedup) pool = pool.filter((q) => !q.isDuplicate);
    return pool.length;
  }

  function renderHistoryStrip() {
    const h = state.history;
    const strip = $("history-strip");
    if (h.sessions === 0 && h.wrongIds.length === 0) {
      strip.classList.add("hidden");
      return;
    }
    strip.classList.remove("hidden");
    $("stat-sessions").textContent = String(h.sessions);
    $("stat-wrong").textContent = String(h.wrongIds.length);
    $("stat-last").textContent = h.lastScore || "—";
    const btnWrong = $("btn-practice-wrong-home");
    btnWrong.disabled = h.wrongIds.length === 0;
    btnWrong.textContent = h.wrongIds.length > 0
      ? `Ôn lại ${h.wrongIds.length} câu từng sai`
      : "Chưa có câu sai";
  }

  function renderMockGrid() {
    const grid = $("mock-grid");
    grid.innerHTML = "";
    for (const m of MOCK_META) {
      const active = state.config.mocks.includes(m.mock);
      const countLabel = (m.mock === 1 && state.config.dedup) ? "39" : String(m.count);
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "mock-chip" + (active ? " active" : "");
      btn.innerHTML = `
        <span class="mock-chip-main">
          <span class="mock-chip-name">Mock ${m.mock}</span>
          <span class="mock-chip-topic">${escapeHtml(m.topic)}</span>
        </span>
        <span class="mock-chip-count tabular">${countLabel}</span>
      `;
      btn.addEventListener("click", () => {
        const idx = state.config.mocks.indexOf(m.mock);
        if (idx >= 0) state.config.mocks.splice(idx, 1);
        else state.config.mocks.push(m.mock);
        state.config.mocks.sort((a, b) => a - b);
        renderMockGrid();
        updateSetupFooter();
      });
      grid.appendChild(btn);
    }
  }

  function updateSetupFooter() {
    const poolSize = getFilteredPoolSize();
    const mockCount = state.config.mocks.length;
    const desired = state.config.count === "all" ? poolSize : Math.min(Number(state.config.count) || 0, poolSize);
    const btnStart = $("btn-start");
    if (poolSize === 0 || desired <= 0) {
      $("pool-note").textContent = "Hãy chọn ít nhất 1 Mock test.";
      btnStart.disabled = true;
      btnStart.textContent = "Bắt đầu làm bài";
    } else {
      $("pool-note").textContent = `Nguồn: ${poolSize} câu từ ${mockCount} Mock · Lượt này lấy ngẫu nhiên ${desired} câu.`;
      btnStart.disabled = false;
      btnStart.textContent = `Bắt đầu làm bài (${desired} câu)`;
    }
  }

  function startSession(overrideOnlyIds) {
    const cfg = Object.assign({}, state.config, {
      onlyIds: overrideOnlyIds || null,
      count: overrideOnlyIds ? "all" : state.config.count,
    });
    const items = buildSessionItems(ALL_QUESTIONS, cfg);
    if (items.length === 0) return;

    state.items = items;
    state.current = 0;
    state.submitted = false;
    state.startedAt = Date.now();
    state.elapsedSec = 0;
    $("q-map").classList.add("hidden");

    if (state.timerId) clearInterval(state.timerId);
    state.timerId = setInterval(() => {
      state.elapsedSec = Math.floor((Date.now() - state.startedAt) / 1000);
      $("top-timer").textContent = formatDuration(state.elapsedSec);
    }, 1000);
    $("top-timer").textContent = "00:00";

    showView("quiz");
    renderCurrentQuestion();
  }

  function formatLabel(item) {
    if (item.format === "mcq" || item.recallHintedMcq) return "Trắc nghiệm";
    if (item.format === "tf") return "Đúng / Sai";
    return "Tự nhớ đáp án";
  }

  function shouldShowFeedbackNow(item) {
    if (state.submitted) return true;
    if (state.config.mode === "practice" && item.answer !== null) return true;
    return false;
  }

  function updateTopBar() {
    const total = state.items.length;
    const answered = state.items.filter((it) => it.answer !== null).length;
    $("top-pos").textContent = `${state.current + 1} / ${total}`;
    $("top-answered").textContent = `Đã làm: ${answered}`;
    $("top-progress").style.width = `${Math.round(((state.current + 1) / total) * 100)}%`;
  }

  function renderQuestionMap() {
    const grid = $("q-map-grid");
    grid.innerHTML = "";
    state.items.forEach((it, idx) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "q-dot tabular";
      btn.textContent = String(idx + 1);
      if (idx === state.current) btn.classList.add("current");
      if (it.flagged) btn.classList.add("flagged");

      const res = isItemCorrect(it);
      if (res !== null) {
        if (state.config.mode === "practice" || state.submitted) {
          btn.classList.add(res ? "ok" : "err");
        } else {
          btn.classList.add("answered");
        }
      }
      btn.addEventListener("click", () => {
        state.current = idx;
        renderCurrentQuestion();
      });
      grid.appendChild(btn);
    });
  }

  function renderCurrentQuestion() {
    const item = state.items[state.current];
    if (!item) return;

    updateTopBar();
    $("q-mock-tag").textContent = `Mock ${item.q.mock} · ${item.q.mockTopic}`;
    $("q-id-tag").textContent = item.q.id;
    $("q-format-tag").textContent = formatLabel(item);

    const flagBtn = $("btn-flag");
    flagBtn.classList.toggle("flagged", item.flagged);
    $("flag-label").textContent = item.flagged ? "Đã đánh dấu" : "Đánh dấu";

    $("q-stem").innerHTML = item.q.questionHtml;

    const container = $("q-interactive");
    container.innerHTML = "";

    const locked = state.config.mode === "practice" && item.answer !== null;
    const showResult = shouldShowFeedbackNow(item);

    if (item.format === "mcq" || item.recallHintedMcq) {
      renderMcqArea(container, item, locked, showResult);
    } else if (item.format === "tf") {
      renderTfArea(container, item, locked, showResult);
    } else {
      renderRecallArea(container, item, showResult);
    }

    renderFeedbackBox(item, showResult);

    $("btn-prev").disabled = state.current === 0;
    const isLast = state.current === state.items.length - 1;
    $("btn-next").textContent = isLast ? "Nộp bài & Chấm điểm" : "Câu tiếp →";

    if (!$("q-map").classList.contains("hidden")) {
      renderQuestionMap();
    }
  }

  function renderMcqArea(container, item, locked, showResult) {
    const list = document.createElement("div");
    list.className = "options-list";

    item.displayOptions.forEach((opt, idx) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "opt-btn";
      btn.disabled = locked;

      if (showResult) {
        if (idx === item.correctDisplayIdx) btn.classList.add("correct");
        else if (item.answer === idx) btn.classList.add("wrong");
      } else if (item.answer === idx) {
        btn.classList.add("selected");
      }

      btn.innerHTML = `
        <span class="opt-key">${LETTERS[idx]}</span>
        <span class="opt-text">${opt.html}</span>
      `;
      btn.addEventListener("click", () => {
        if (locked) return;
        item.answer = idx;
        renderCurrentQuestion();
      });
      list.appendChild(btn);
    });

    container.appendChild(list);
  }

  function renderTfArea(container, item, locked, showResult) {
    const box = document.createElement("div");
    box.className = "tf-proposal";
    box.innerHTML = `
      <div class="tf-proposal-label">Phương án đề xuất</div>
      <div class="tf-proposal-body">${item.tf.proposedHtml}</div>
    `;
    container.appendChild(box);

    const prompt = document.createElement("p");
    prompt.className = "tf-prompt";
    prompt.textContent = "Phương án đề xuất trên có phải là đáp án đúng cho câu hỏi này không?";
    container.appendChild(prompt);

    const list = document.createElement("div");
    list.className = "options-list two-col";

    const choices = [
      { val: true, key: "1", label: "Đúng — Đây là đáp án đúng" },
      { val: false, key: "2", label: "Sai — Không phải đáp án đúng" },
    ];

    choices.forEach((ch) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "opt-btn";
      btn.disabled = locked;

      if (showResult) {
        if (ch.val === item.tf.expectedBool) btn.classList.add("correct");
        else if (item.answer === ch.val) btn.classList.add("wrong");
      } else if (item.answer === ch.val) {
        btn.classList.add("selected");
      }

      btn.innerHTML = `
        <span class="opt-key">${ch.key}</span>
        <span class="opt-text">${ch.label}</span>
      `;
      btn.addEventListener("click", () => {
        if (locked) return;
        item.answer = ch.val;
        renderCurrentQuestion();
      });
      list.appendChild(btn);
    });

    container.appendChild(list);
  }

  function renderRecallArea(container, item) {
    const wrap = document.createElement("div");
    wrap.className = "recall-box";

    const ta = document.createElement("textarea");
    ta.className = "recall-input";
    ta.placeholder = "Tự gõ nhanh ý trả lời của bạn trước khi mở đáp án (không bắt buộc)...";
    ta.value = item.recallNote;
    ta.addEventListener("input", (e) => {
      item.recallNote = e.target.value;
    });
    wrap.appendChild(ta);

    if (!item.recallRevealed) {
      const actions = document.createElement("div");
      actions.className = "recall-actions";

      const btnReveal = document.createElement("button");
      btnReveal.type = "button";
      btnReveal.className = "btn-primary";
      btnReveal.textContent = "Hiện đáp án chính thức (Space)";
      btnReveal.addEventListener("click", () => {
        item.recallRevealed = true;
        renderCurrentQuestion();
      });

      const btnHint = document.createElement("button");
      btnHint.type = "button";
      btnHint.className = "btn-secondary";
      btnHint.textContent = "Gợi ý: hiện 4 phương án trắc nghiệm";
      btnHint.addEventListener("click", () => {
        item.recallHintedMcq = true;
        renderCurrentQuestion();
      });

      actions.appendChild(btnReveal);
      actions.appendChild(btnHint);
      wrap.appendChild(actions);
    } else {
      const rev = document.createElement("div");
      rev.className = "recall-reveal";
      const correctOpt = item.q.options[item.q.correctIndex];
      rev.innerHTML = `
        <div class="recall-answer-label">Đáp án chính thức</div>
        <div class="recall-answer-text">${correctOpt.html}</div>
        ${item.q.feedback ? `<div class="feedback-note">${escapeHtml(item.q.feedback)}</div>` : ""}
      `;

      const sg = document.createElement("div");
      sg.className = "recall-selfgrade";

      const btnYes = document.createElement("button");
      btnYes.type = "button";
      btnYes.className = item.answer === true ? "btn-ok" : "btn-secondary";
      btnYes.textContent = "Đã nhớ đúng (1)";
      btnYes.addEventListener("click", () => {
        item.answer = true;
        renderCurrentQuestion();
      });

      const btnNo = document.createElement("button");
      btnNo.type = "button";
      btnNo.className = item.answer === false ? "btn-danger-ghost" : "btn-secondary";
      btnNo.textContent = "Chưa nhớ / Nhớ sai (2)";
      btnNo.addEventListener("click", () => {
        item.answer = false;
        renderCurrentQuestion();
      });

      sg.appendChild(btnYes);
      sg.appendChild(btnNo);
      rev.appendChild(sg);
      wrap.appendChild(rev);
    }

    container.appendChild(wrap);
  }

  function renderFeedbackBox(item, showResult) {
    const box = $("q-feedback");
    if (!showResult || (item.format === "recall" && !item.recallHintedMcq)) {
      box.classList.add("hidden");
      return;
    }

    const ok = isItemCorrect(item);
    box.classList.remove("hidden", "is-ok", "is-err");
    box.classList.add(ok ? "is-ok" : "is-err");

    const correctOpt = item.q.options[item.q.correctIndex];
    let answerLine = "";
    if (item.format === "mcq" || item.recallHintedMcq) {
      answerLine = `Đáp án đúng: <strong>${LETTERS[item.correctDisplayIdx]}.</strong> ${correctOpt.html}`;
    } else if (item.format === "tf") {
      answerLine = item.tf.expectedBool
        ? `Nhận định <strong>ĐÚNG</strong> — đây chính là đáp án đúng.`
        : `Nhận định <strong>SAI</strong>. Đáp án đúng là: ${correctOpt.html}`;
    }

    const fbText = item.q.feedback
      ? escapeHtml(item.q.feedback)
      : "Câu này không có phần giải thích kèm theo trên Moodle.";

    box.innerHTML = `
      <div class="feedback-verdict">${ok ? "Chính xác" : "Chưa chính xác"}</div>
      <div class="feedback-answer">${answerLine}</div>
      <div class="feedback-note">${fbText}</div>
    `;
  }

  function finishSession() {
    const unanswered = state.items.filter((it) => it.answer === null).length;
    if (unanswered > 0 && state.config.mode === "exam") {
      const ok = window.confirm(`Bạn còn ${unanswered} câu chưa trả lời. Vẫn nộp bài và chấm điểm ngay?`);
      if (!ok) return;
    }

    state.submitted = true;
    if (state.timerId) {
      clearInterval(state.timerId);
      state.timerId = null;
    }
    state.elapsedSec = Math.floor((Date.now() - state.startedAt) / 1000);

    const report = gradeSession(state.items);

    // Update persistent wrong-answer bank: add newly missed, remove mastered
    const wrongSet = new Set(state.history.wrongIds);
    for (const it of state.items) {
      const r = isItemCorrect(it);
      if (r === true) wrongSet.delete(it.q.id);
      else if (r === false) wrongSet.add(it.q.id);
    }
    state.history.sessions += 1;
    state.history.wrongIds = Array.from(wrongSet);
    state.history.lastScore = `${report.score10}/10 (${report.correct}/${report.total})`;
    saveHistory();

    renderResults(report);
    showView("result");
  }

  function renderResults(report) {
    $("res-score10").innerHTML = `${report.score10.toFixed(1)} <span>/ 10</span>`;
    $("res-correct").textContent = `${report.correct} / ${report.total}`;
    $("res-pct").textContent = `${report.pct}%`;
    $("res-skipped").textContent = String(report.skipped);
    $("res-time").textContent = formatDuration(state.elapsedSec);

    const tbody = $("res-breakdown");
    tbody.innerHTML = "";
    for (const row of report.breakdown) {
      const pct = Math.round((row.correct / row.total) * 100);
      const tr = document.createElement("tr");
      tr.innerHTML = `
        <td><strong>Mock ${row.mock}</strong></td>
        <td>${escapeHtml(row.topic)}</td>
        <td class="num">${row.correct} / ${row.total}</td>
        <td class="num">${pct}%</td>
      `;
      tbody.appendChild(tr);
    }

    const btnRetry = $("btn-retry-wrong");
    if (report.wrongIds.length > 0) {
      btnRetry.classList.remove("hidden");
      btnRetry.textContent = `Làm lại ${report.wrongIds.length} câu sai / bỏ trống`;
      btnRetry.onclick = () => startSession(report.wrongIds);
    } else {
      btnRetry.classList.add("hidden");
    }

    state.reviewFilter = report.wrongIds.length > 0 ? "wrong" : "all";
    document.querySelectorAll("#review-filters .pill-btn").forEach((b) => {
      b.classList.toggle("active", b.dataset.filter === state.reviewFilter);
    });
    renderReviewList();
  }

  function renderReviewList() {
    const list = $("review-list");
    list.innerHTML = "";

    const filtered = state.items
      .map((it, idx) => ({ it, idx, res: isItemCorrect(it) }))
      .filter(({ it, res }) => {
        if (state.reviewFilter === "wrong") return res !== true;
        if (state.reviewFilter === "correct") return res === true;
        if (state.reviewFilter === "flagged") return it.flagged;
        return true;
      });

    if (filtered.length === 0) {
      list.innerHTML = `<div class="review-item" style="color:var(--ink-2);">Không có câu nào trong mục lọc này.</div>`;
      return;
    }

    for (const { it, idx, res } of filtered) {
      const card = document.createElement("article");
      card.className = "review-item " + (res === true ? "is-ok" : res === false ? "is-err" : "");

      const statusBadge = res === true
        ? `<span class="review-status ok">Đúng</span>`
        : res === false
          ? `<span class="review-status err">Sai</span>`
          : `<span class="review-status skip">Bỏ trống</span>`;

      const correctOpt = it.q.options[it.q.correctIndex];
      let userText = "Chưa trả lời";
      if (it.answer !== null) {
        if (it.format === "mcq" || it.recallHintedMcq) {
          userText = `${LETTERS[it.answer]}. ${it.displayOptions[it.answer].html}`;
        } else if (it.format === "tf") {
          userText = it.answer ? "Đúng (chọn phương án đề xuất là đúng)" : "Sai (chọn phương án đề xuất là sai)";
        } else {
          userText = it.answer ? "Tự đánh giá: Đã nhớ đúng" : "Tự đánh giá: Chưa nhớ";
          if (it.recallNote.trim()) {
            userText += ` — Ghi chú: "${escapeHtml(it.recallNote.trim())}"`;
          }
        }
      }

      const tfExtra = it.format === "tf"
        ? `<div><strong>Phương án đã đề xuất:</strong> ${it.tf.proposedHtml} <em>(${it.tf.expectedBool ? "Đúng" : "Sai"})</em></div>`
        : "";

      card.innerHTML = `
        <div class="q-meta" style="margin-bottom:10px;">
          <div class="q-meta-left">
            <span class="tag mono">Câu ${idx + 1}</span>
            <span class="tag">Mock ${it.q.mock} · ${it.q.id}</span>
            <span class="tag format">${formatLabel(it)}</span>
          </div>
          ${statusBadge}
        </div>
        <div class="q-stem" style="margin-bottom:0;font-size:0.98rem;">${it.q.questionHtml}</div>
        <div class="review-ans-block">
          ${tfExtra}
          <div><strong>Bạn chọn:</strong> ${userText}</div>
          <div><strong>Đáp án đúng:</strong> ${correctOpt.html}</div>
          ${it.q.feedback ? `<div class="feedback-note"><strong>Giải thích:</strong> ${escapeHtml(it.q.feedback)}</div>` : ""}
        </div>
      `;
      list.appendChild(card);
    }
  }

  function wireEvents() {
    $("btn-select-all").addEventListener("click", () => {
      state.config.mocks = [1, 2, 3, 4, 5, 6, 7];
      renderMockGrid();
      updateSetupFooter();
    });

    $("btn-select-none").addEventListener("click", () => {
      state.config.mocks = [];
      renderMockGrid();
      updateSetupFooter();
    });

    $("chk-dedup").addEventListener("change", (e) => {
      state.config.dedup = e.target.checked;
      renderMockGrid();
      updateSetupFooter();
    });

    $("chk-shuffle-opts").addEventListener("change", (e) => {
      state.config.shuffleOptions = e.target.checked;
    });

    document.querySelectorAll("#style-row .mode-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.config.style = btn.dataset.style;
        document.querySelectorAll("#style-row .mode-btn").forEach((b) => b.classList.toggle("active", b === btn));
      });
    });

    document.querySelectorAll("#mode-row .mode-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.config.mode = btn.dataset.mode;
        document.querySelectorAll("#mode-row .mode-btn").forEach((b) => b.classList.toggle("active", b === btn));
      });
    });

    document.querySelectorAll("#count-row .pill-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.config.count = btn.dataset.count === "all" ? "all" : Number(btn.dataset.count);
        $("custom-count").value = "";
        document.querySelectorAll("#count-row .pill-btn").forEach((b) => b.classList.toggle("active", b === btn));
        updateSetupFooter();
      });
    });

    $("custom-count").addEventListener("input", (e) => {
      const v = parseInt(e.target.value, 10);
      if (v > 0) {
        state.config.count = v;
        document.querySelectorAll("#count-row .pill-btn").forEach((b) => b.classList.remove("active"));
        updateSetupFooter();
      }
    });

    $("btn-start").addEventListener("click", () => startSession(null));

    $("btn-practice-wrong-home").addEventListener("click", () => {
      if (state.history.wrongIds.length > 0) startSession(state.history.wrongIds);
    });

    $("btn-clear-history").addEventListener("click", () => {
      if (!window.confirm("Xóa lịch sử luyện tập và danh sách câu từng làm sai?")) return;
      state.history = { sessions: 0, wrongIds: [], lastScore: null };
      saveHistory();
      renderHistoryStrip();
    });

    $("btn-exit-quiz").addEventListener("click", () => {
      if (state.timerId) {
        clearInterval(state.timerId);
        state.timerId = null;
      }
      renderHistoryStrip();
      showView("setup");
    });

    $("btn-toggle-map").addEventListener("click", () => {
      const m = $("q-map");
      m.classList.toggle("hidden");
      if (!m.classList.contains("hidden")) renderQuestionMap();
    });

    $("btn-submit-top").addEventListener("click", finishSession);

    $("btn-flag").addEventListener("click", () => {
      const it = state.items[state.current];
      if (!it) return;
      it.flagged = !it.flagged;
      renderCurrentQuestion();
    });

    $("btn-prev").addEventListener("click", () => {
      if (state.current > 0) {
        state.current -= 1;
        renderCurrentQuestion();
      }
    });

    $("btn-next").addEventListener("click", () => {
      if (state.current < state.items.length - 1) {
        state.current += 1;
        renderCurrentQuestion();
      } else {
        finishSession();
      }
    });

    $("btn-new-shuffle").addEventListener("click", () => startSession(null));
    $("btn-back-setup").addEventListener("click", () => {
      renderHistoryStrip();
      showView("setup");
    });

    document.querySelectorAll("#review-filters .pill-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.reviewFilter = btn.dataset.filter;
        document.querySelectorAll("#review-filters .pill-btn").forEach((b) => b.classList.toggle("active", b === btn));
        renderReviewList();
      });
    });

    // Keyboard shortcuts in quiz view
    document.addEventListener("keydown", (e) => {
      if (state.view !== "quiz") return;
      const tag = (e.target && e.target.tagName) || "";
      if (tag === "TEXTAREA" || tag === "INPUT") return;

      const item = state.items[state.current];
      if (!item) return;

      if (e.key === "ArrowLeft" && state.current > 0) {
        e.preventDefault();
        state.current -= 1;
        renderCurrentQuestion();
      } else if (e.key === "ArrowRight" || e.key === "Enter") {
        e.preventDefault();
        if (state.current < state.items.length - 1) {
          state.current += 1;
          renderCurrentQuestion();
        } else {
          finishSession();
        }
      } else if (e.key === "f" || e.key === "F") {
        e.preventDefault();
        item.flagged = !item.flagged;
        renderCurrentQuestion();
      } else if (e.key === " " && item.format === "recall" && !item.recallHintedMcq && !item.recallRevealed) {
        e.preventDefault();
        item.recallRevealed = true;
        renderCurrentQuestion();
      } else if (["1", "2", "3", "4"].includes(e.key)) {
        const num = Number(e.key);
        const locked = state.config.mode === "practice" && item.answer !== null;
        if (item.format === "mcq" || item.recallHintedMcq) {
          if (!locked) {
            item.answer = num - 1;
            renderCurrentQuestion();
          }
        } else if (item.format === "tf" && (num === 1 || num === 2)) {
          if (!locked) {
            item.answer = num === 1;
            renderCurrentQuestion();
          }
        } else if (item.format === "recall" && item.recallRevealed && (num === 1 || num === 2)) {
          item.answer = num === 1;
          renderCurrentQuestion();
        }
      }
    });
  }

  function init() {
    renderMockGrid();
    renderHistoryStrip();
    updateSetupFooter();
    wireEvents();
  }

  init();
})(typeof window !== "undefined" ? window : globalThis);
