(function () {
  'use strict';
  var D = window.LA_DATA || { topics: [], chapters: [], diagrams: {}, questions: [], examSpec: { slots: [] } };
  var $ = function (s, r) { return (r || document).querySelector(s); };
  var $$ = function (s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); };
  var qById = new Map(D.questions.map(function (q) { return [q.id, q]; }));
  var topicById = new Map(D.topics.map(function (t) { return [t.id, t]; }));
  var chapterById = new Map(D.chapters.map(function (c) { return [c.id, c]; }));
  var bank = D.questions.filter(function (q) { return q.role === 'bank'; });
  var LETTERS = 'ABCDEFGH';
  var TYPE_LABEL = { single: '单选题', multi: '多选题', judge: '判断题', fill: '填空题', big: '解答题' };
  var DIFF_LABEL = { 1: '基础', 2: '进阶', 3: '综合' };
  var SOURCE_LABEL = { quick: '随堂速测', practice: '专项练习', exam: '综合模拟' };
  var STORAGE_KEY = 'linalg_v2_state_20270102';
  var LAST_EXAM_KEY = 'linalg_v2_last_exam_20270102';
  function freshState() {
    return { completed: [], attempts: [], mistakes: {}, quick: {}, lastExamIds: [] };
  }
  function loadState() {
    try {
      var raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return freshState();
      var obj = JSON.parse(raw);
      if (!obj || !Array.isArray(obj.completed) || !Array.isArray(obj.attempts) || !obj.mistakes) return freshState();
      obj.completed = obj.completed.map(Number).filter(function (n) { return n >= 0 && n < 23; });
      obj.attempts = Array.isArray(obj.attempts) ? obj.attempts : [];
      obj.mistakes = obj.mistakes && typeof obj.mistakes === 'object' ? obj.mistakes : {};
      obj.quick = obj.quick && typeof obj.quick === 'object' ? obj.quick : {};
      obj.lastExamIds = Array.isArray(obj.lastExamIds) ? obj.lastExamIds : [];
      return Object.assign(freshState(), obj);
    } catch (e) { return freshState(); }
  }
  var S = loadState();
  var ui = { view: 'home', lessonId: firstIncompleteId(), practice: null, exam: null, quickDraft: {} };
  var examTimer = null;
  var toastTimer = null;

  function saveState() { try { localStorage.setItem(STORAGE_KEY, JSON.stringify(S)); } catch (e) {} }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (ch) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch];
    });
  }
  function shuffle(arr) {
    var a = arr.slice();
    for (var i = a.length - 1; i > 0; i--) { var j = Math.floor(Math.random() * (i + 1)); var t = a[i]; a[i] = a[j]; a[j] = t; }
    return a;
  }
  function pickOne(arr) { return arr.length ? arr[Math.floor(Math.random() * arr.length)] : null; }
  function completedSet() { return new Set(S.completed.map(Number)); }
  function isCompleted(id) { return S.completed.indexOf(id) >= 0; }
  function firstIncompleteId() {
    for (var i = 0; i < D.topics.length; i++) { if (S.completed.indexOf(D.topics[i].id) < 0) return D.topics[i].id; }
    return D.topics.length ? D.topics[D.topics.length - 1].id : 0;
  }
  function nextIncomplete() {
    for (var i = 0; i < D.topics.length; i++) { if (S.completed.indexOf(D.topics[i].id) < 0) return D.topics[i]; }
    return null;
  }
  function typeLabel(q) { return TYPE_LABEL[q.type] || '题目'; }
  function openCount() { return Object.keys(S.mistakes).filter(function (k) { return !S.mistakes[k].solved; }).length; }
  function statCards() {
    var attempts = S.attempts;
    var avg = attempts.length ? Math.round(attempts.reduce(function (a, x) { return a + (x.score || 0); }, 0) / attempts.length * 100) : null;
    var solved = Object.keys(S.mistakes).filter(function (k) { return S.mistakes[k].solved; }).length;
    return { attempts: attempts.length, avg: avg, wrong: openCount(), solved: solved, completed: completedSet().size };
  }
  function causeCounts() {
    var m = {};
    S.attempts.forEach(function (a) {
      if (a.correct) return;
      (a.causes || []).forEach(function (c) {
        var key = c.cause || '未分类';
        if (!m[key]) m[key] = { cause: key, count: 0, hint: c.hint || '' };
        m[key].count++;
      });
    });
    return Object.keys(m).map(function (k) { return m[k]; }).sort(function (a, b) { return b.count - a.count; });
  }
  function chapterMastery() {
    return D.chapters.map(function (c) {
      var list = S.attempts.filter(function (a) { var q = qById.get(a.qid); return q && q.chapter === c.id; });
      var pct = list.length ? Math.round(list.reduce(function (s, a) { return s + (a.score || 0); }, 0) / list.length * 100) : null;
      return { chapter: c, pct: pct, count: list.length };
    });
  }
  function normVal(s) {
    return String(s == null ? '' : s).trim().toLowerCase()
      .replace(/[−–—]/g, '-').replace(/[＝]/g, '=').replace(/[，]/g, ',')
      .replace(/（/g, '(').replace(/）/g, ')').replace(/\s+/g, '')
      .replace(/^\\left|\\right/g, '').replace(/^\\+|\\+$/g, '');
  }
  function stripLabel(s) {
    return s.replace(/^(?:x_?[0-9₁₂₃₄]+|k|λ|答案|ans)[:=]/, '');
  }
  function parseNum(s) {
    var t = normVal(s).replace(/^\+/, '');
    if (/^[+-]?\d+(?:\.\d+)?\/[+-]?\d+(?:\.\d+)?$/.test(t)) {
      var p = t.split('/'); var n = Number(p[0]) / Number(p[1]); return isFinite(n) ? n : null;
    }
    if (/^[+-]?(?:\d+\.?\d*|\.\d+)$/.test(t)) { var x = Number(t); return isFinite(x) ? x : null; }
    return null;
  }
  function matchValue(input, accept) {
    var nv = normVal(input), nv2 = stripLabel(nv);
    var list = (accept || []).map(normVal);
    if (list.indexOf(nv) >= 0 || list.indexOf(nv2) >= 0) return true;
    var n = parseNum(input);
    if (n !== null) {
      for (var i = 0; i < list.length; i++) {
        var m = parseNum(list[i]);
        if (m !== null && Math.abs(n - m) <= 1e-8 * Math.max(1, Math.abs(m))) return true;
      }
    }
    return false;
  }
  function addCause(list, cause, hint) {
    if (!cause) cause = '概念或方法错误';
    for (var i = 0; i < list.length; i++) if (list[i].cause === cause) return;
    list.push({ cause: cause, hint: hint || '回到定义或关键步骤再核对一次。' });
  }
  function diagnoseBlank(blank, input) {
    var v = String(input == null ? '' : input).trim();
    if (!v) return { cause: '未作答', hint: '先写出你能确定的一步，再对照解析。' };
    var wrong = blank.wrong || [];
    for (var i = 0; i < wrong.length; i++) {
      if (matchValue(v, [wrong[i].value])) return { cause: wrong[i].cause || blank.fallbackCause || '概念或方法错误', hint: wrong[i].hint || blank.fallbackHint || '' };
    }
    var n = parseNum(v), e = parseNum((blank.accept || [])[0]);
    if (n !== null && e !== null) {
      if (Math.abs(n + e) < 1e-8 * Math.max(1, Math.abs(e))) return { cause: '符号错误', hint: '你的答案和正确答案只差一个负号，检查正负号或减法方向。' };
      if (Math.abs(Math.abs(n) - Math.abs(e) * 2) < 1e-8 * Math.max(1, Math.abs(e) * 2)) return { cause: '倍数/系数错误', hint: '你的答案刚好是正确答案的 2 倍，检查公式里漏除的 2 或提公因子。' };
      if (Math.abs(Math.abs(n) * 2 - Math.abs(e)) < 1e-8 * Math.max(1, Math.abs(e))) return { cause: '倍数/系数错误', hint: '你的答案只有正确答案的一半，检查是否少乘了一步因子。' };
    }
    return { cause: blank.fallbackCause || '概念或方法错误', hint: blank.fallbackHint || '对照解析，找出自己卡住的那一步。' };
  }
  function gradeQuestion(q, given) {
    var arr = Array.isArray(given) ? given : [];
    if (q.options) {
      var selected = [];
      arr.forEach(function (x) { var n = Number(x); if (isFinite(n) && n >= 0 && n < q.options.length && selected.indexOf(n) < 0) selected.push(n); });
      selected.sort(function (a, b) { return a - b; });
      var correct = q.options.map(function (o, i) { return o.ok ? i : -1; }).filter(function (i) { return i >= 0; });
      var causes = [];
      if (q.type === 'multi') {
        var hit = selected.filter(function (i) { return q.options[i].ok; });
        var extra = selected.filter(function (i) { return !q.options[i].ok; });
        var missing = correct.filter(function (i) { return selected.indexOf(i) < 0; });
        var full = !missing.length && !extra.length && selected.length > 0;
        if (!selected.length) addCause(causes, '未作答', '本题至少选择两个正确选项；先把确定的选项找出来。');
        extra.forEach(function (i) { addCause(causes, q.options[i].cause || '多选', q.options[i].hint || '这个选项不一定成立，试着找反例。'); });
        if (missing.length && selected.length) addCause(causes, '漏选', '正确选项里还有 ' + missing.map(function (i) { return LETTERS[i]; }).join('、') + ' 没选，逐项核对定义。');
        var score = full ? 1 : Math.max(0, (hit.length - extra.length) / Math.max(1, correct.length));
        if (score > 1) score = 1;
        return { correct: full, score: score, causes: causes, givenText: selected.map(function (i) { return LETTERS[i] + '. ' + q.options[i].text; }).join('；') };
      }
      var sel = selected[0];
      var ok = selected.length === 1 && !!q.options[sel].ok;
      if (!selected.length) addCause(causes, '未作答', '先选一个你最确定的选项，再核对定义。');
      else if (!ok) {
        selected.forEach(function (i) { addCause(causes, q.options[i].cause || '概念或方法错误', q.options[i].hint || '这个选项错在哪里？回到定义检查。'); });
      }
      return { correct: ok, score: ok ? 1 : 0, causes: causes, givenText: selected.length ? selected.map(function (i) { return LETTERS[i] + '. ' + q.options[i].text; }).join('；') : '未作答' };
    }
    var values = q.blanks.map(function (b, i) { return typeof arr[i] === 'string' ? arr[i] : (arr[i] == null ? '' : String(arr[i])); });
    var blankResults = q.blanks.map(function (b, i) { return { correct: matchValue(values[i], b.accept), given: values[i], expected: b.accept[0] }; });
    var bc = [];
    blankResults.forEach(function (r, i) { if (!r.correct) { var d = diagnoseBlank(q.blanks[i], values[i]); addCause(bc, d.cause, d.hint); } });
    var scoreB = q.blanks.length ? blankResults.filter(function (r) { return r.correct; }).length / q.blanks.length : 0;
    return { correct: blankResults.every(function (r) { return r.correct; }), score: scoreB, causes: bc, blankResults: blankResults, givenText: values.join('；') || '未作答' };
  }
  function describeGiven(q, given) {
    if (!given || !given.length) return '未作答';
    if (q.options) return given.map(function (i) { return LETTERS[Number(i)] ? LETTERS[Number(i)] + '. ' + q.options[Number(i)].text : ''; }).filter(Boolean).join('；');
    return given.map(function (v, i) { var b = q.blanks[i]; return (b && b.label ? b.label + '：' : '第 ' + (i + 1) + ' 空：') + (v || '（空）'); }).join('；');
  }
  function recordOutcome(q, source, given, res) {
    var at = Date.now();
    S.attempts.push({ qid: q.id, source: source, correct: !!res.correct, score: res.score, causes: res.causes || [], at: at });
    if (S.attempts.length > 1500) S.attempts = S.attempts.slice(-1500);
    if (!res.correct) {
      var prev = S.mistakes[q.id] || {};
      S.mistakes[q.id] = Object.assign({}, prev, { count: (prev.count || 0) + 1, solved: false, lastAt: at, causes: res.causes || [], given: given, givenText: describeGiven(q, given), source: source });
    } else if (S.mistakes[q.id]) {
      S.mistakes[q.id].solved = true; S.mistakes[q.id].resolvedAt = at;
    }
    saveState();
  }
  function toast(text, tone) {
    var t = $('#toast'); if (!t) return;
    t.textContent = text; t.className = 'toast show ' + (tone || '');
    clearTimeout(toastTimer); toastTimer = setTimeout(function () { t.className = 'toast ' + (tone || ''); }, 2300);
  }
  function renderMath(root) {
    if (!root || !window.renderMathInElement) return;
    try {
      window.renderMathInElement(root, { throwOnError: false, strict: 'ignore', ignoredTags: ['script', 'noscript', 'style', 'textarea', 'pre', 'code', 'option'], errorColor: '#b5493a', delimiters: [{ left: '$$', right: '$$', display: true }, { left: '\\[', right: '\\]', display: true }, { left: '\\(', right: '\\)', display: false }, { left: '$', right: '$', display: false }] });
    } catch (e) {}
  }
  function formatTime(ms) { var s = Math.max(0, Math.ceil(ms / 1000)); return String(Math.floor(s / 60)).padStart(2, '0') + ':' + String(s % 60).padStart(2, '0'); }
  function pointsBreakdown() {
    var out = {};
    (D.examSpec.slots || []).forEach(function (sl) { out[sl.type] = (out[sl.type] || 0) + sl.points; });
    return out;
  }

  function correctAnswerText(q) {
    if (q.options) {
      return q.options.map(function (o, i) { return o.ok ? LETTERS[i] + '. ' + o.text : null; }).filter(Boolean).join('　');
    }
    return q.blanks.map(function (b, i) { return (b.label || ('第 ' + (i + 1) + ' 空')) + ' → ' + b.accept.join(' / '); }).join('；');
  }
  function topicLinksHtml(q) {
    var ids = Array.isArray(q.topics) ? q.topics : [];
    var seen = {};
    return ids.filter(function (id) { if (seen[id] || !topicById.get(id)) return false; seen[id] = true; return true; }).map(function (id) {
      return '<button type="button" class="text-link" data-open-lesson="' + id + '">' + esc(topicById.get(id).title) + '</button>';
    }).join(' · ');
  }
  function questionCardHtml(q, o) {
    o = o || {};
    var given = Array.isArray(o.given) ? o.given : [];
    var res = o.result || null;
    var graded = !!res;
    var cls = 'q-card' + (graded ? (res.correct ? ' graded-correct' : ' graded-wrong') : '');
    var out = [];
    out.push('<article class="' + cls + '" data-scope="' + esc(o.scope || '') + '" data-qid="' + esc(q.id) + '" data-uid="' + esc(o.uid || q.id) + '">');
    out.push('<div class="q-meta">');
    if (o.index != null) out.push('<span class="q-pill">第 ' + (o.index + 1) + ' 题</span>');
    out.push('<span class="q-type ' + q.type + '">' + typeLabel(q) + '</span>');
    if (o.points != null) out.push('<span class="q-pill points">' + o.points + ' 分</span>');
    if (o.showTopic !== false) {
      var ch = chapterById.get(q.chapter);
      if (ch) out.push('<span class="q-pill">' + esc(ch.label) + ' · ' + esc(ch.name) + '</span>');
    }
    out.push('<span class="q-pill">' + (DIFF_LABEL[q.difficulty] || '基础') + '</span>');
    out.push('</div>');
    out.push('<div class="q-stem">' + esc(q.stem) + '</div>');
    if (q.type === 'multi') out.push('<div class="q-instruction">多选题：选出所有正确选项；漏选或多选会被计入错因。</div>');
    if (q.type === 'big') out.push('<div class="big-note">大题：把每一问的最终结果填进空格，推导过程写在纸上。系统会按空自动判分。</div>');
    if (q.options) {
      var selected = new Set(given.map(Number));
      out.push('<div class="options">');
      q.options.forEach(function (opt, i) {
        var isSel = selected.has(i);
        var marks = '';
        if (graded) { if (opt.ok) marks += ' correct'; if (isSel && !opt.ok) marks += ' wrong'; }
        out.push('<label class="opt' + marks + '"><input type="' + (q.type === 'multi' ? 'checkbox' : 'radio') + '" name="' + esc((o.uid || q.id) + '-opt') + '" value="' + i + '" data-opt="' + i + '"' + (isSel ? ' checked' : '') + (graded ? ' disabled' : '') + '><span class="opt-letter">' + LETTERS[i] + '</span><span class="opt-text">' + esc(opt.text) + '</span></label>');
      });
      out.push('</div>');
    } else {
      out.push('<div class="blank-grid">');
      q.blanks.forEach(function (b, i) {
        var bres = graded && res.blankResults ? res.blankResults[i] : null;
        var fc = bres ? (bres.correct ? ' good' : ' bad') : '';
        var val = i < given.length && given[i] != null ? String(given[i]) : '';
        out.push('<label class="blank-field' + fc + '"><span class="blank-label">' + esc(b.label || ('第 ' + (i + 1) + ' 空')) + '</span><span class="blank-input-row"><input type="text" autocomplete="off" autocapitalize="off" spellcheck="false" inputmode="text" data-blank="' + i + '" value="' + esc(val) + '" placeholder="填结果"' + (graded ? ' disabled' : '') + '>' + (bres && !bres.correct ? '<span class="expected">应为 ' + esc(b.accept[0]) + '</span>' : '') + '</span></label>');
      });
      out.push('</div>');
    }
    if (graded) {
      if (res.correct) {
        out.push('<div class="q-feedback ok"><div class="fb-head"><span class="fb-mark">✓</span><span class="fb-title">这题答对了</span><span class="fb-score">本题 100%</span></div><div class="diag-title">这次做对了什么</div><ul class="diag-list"><li class="diag-item"><b>步骤与结论对上了</b><span>保留你的判断依据，继续下一题；如果能用自己的话讲出理由，就更稳了。</span></li></ul></div>');
      } else {
        var tone = res.score > 0 ? 'partial' : 'bad';
        var mark = res.score > 0 ? '~' : '×';
        var title = res.score > 0 ? '部分正确，还差一点' : '这题没答对';
        out.push('<div class="q-feedback ' + tone + '"><div class="fb-head"><span class="fb-mark">' + mark + '</span><span class="fb-title">' + title + '</span><span class="fb-score">本题 ' + Math.round(res.score * 100) + '%</span></div><div class="diag-title">自动错因分析</div><ul class="diag-list">');
        var causes = res.causes && res.causes.length ? res.causes : [{ cause: q.fallbackCause || '概念或方法错误', hint: q.fallbackHint || '对照解析检查关键步骤。' }];
        causes.forEach(function (c) { out.push('<li class="diag-item"><b>' + esc(c.cause) + '</b>　<span>' + esc(c.hint || '') + '</span></li>'); });
        out.push('</ul></div>');
      }
    }
    out.push('<details class="q-solution"');
    if (graded && !res.correct) out.push(' open');
    out.push('><summary>查看思路与答案</summary><div class="q-sol-body"><div class="answer-key"><span>正确答案</span>' + esc(correctAnswerText(q)) + '</div><p class="explanation">' + esc(q.explanation) + '</p>');
    var links = topicLinksHtml(q);
    if (links) out.push('<div class="q-source">回看讲义：' + links + '</div>');
    out.push('</div></details></article>');
    return out.join('');
  }

  function captureDraft(box) {
    if (!box) return;
    var q = qById.get(box.getAttribute('data-qid')); if (!q) return;
    var scope = box.getAttribute('data-scope');
    var given = readAnswerFromBox(box, q);
    if (scope === 'quick' && q.topics && q.topics.length) {
      ui.quickDraft[q.topics[0]] = given;
    } else if (scope === 'practice' && ui.practice && !ui.practice.submitted) {
      ui.practice.answers[q.id] = given;
    } else if (scope === 'exam' && ui.exam && !ui.exam.submitted) {
      ui.exam.answers[q.id] = given;
      updateExamAnswered();
    }
  }
  function readAnswerFromBox(box, q) {
    if (!box) return [];
    if (q.options) return $$('input:checked', box).map(function (el) { return Number(el.value); });
    return $$('input[data-blank]', box).map(function (el) { return el.value; });
  }
  function updateExamAnswered() {
    if (!ui.exam || !ui.exam.started) return;
    var n = ui.exam.items.filter(function (it) { var a = ui.exam.answers[it.qid] || []; return a.some(function (v) { return String(v).trim() !== ''; }); }).length;
    var el1 = $('#examAnswered'); if (el1) el1.textContent = n + ' / ' + ui.exam.items.length;
  }
  function currentQuickQ() {
    var t = topicById.get(ui.lessonId);
    if (!t) return null;
    return D.questions.find(function (q) { return q.role === 'quick' && q.topics && q.topics[0] === t.id; }) || null;
  }
  function submitQuick() {
    var t = topicById.get(ui.lessonId); var q = currentQuickQ(); if (!t || !q) return;
    var box = $('#lessonQuick .q-card[data-qid="' + q.id + '"]');
    var given = readAnswerFromBox(box, q);
    var res = gradeQuestion(q, given);
    S.quick[t.id] = { given: given, result: res };
    recordOutcome(q, 'quick', given, res);
    if (res.correct && S.completed.indexOf(t.id) < 0) { S.completed.push(t.id); saveState(); }
    delete ui.quickDraft[t.id];
    renderCurrentView(); updateChrome();
    if (res.correct) toast('答对了，这一节已标记为学会。', 'ok'); else toast('已记入错因本，看看自动诊断。', 'bad');
  }
  function resetQuick() {
    var t = topicById.get(ui.lessonId); if (!t) return;
    delete S.quick[t.id]; delete ui.quickDraft[t.id]; saveState(); renderCurrentView(); updateChrome();
  }

  function updateChrome() {
    var st = statCards();
    var pct = Math.round(st.completed / Math.max(1, D.topics.length) * 100);
    var pt = $('#progressText'); if (pt) pt.textContent = st.completed + ' / ' + D.topics.length;
    var pb = $('#progressBar'); if (pb) pb.style.width = pct + '%';
    var hr = $('#heroRing'); if (hr) hr.style.setProperty('--p', pct);
    var hp = $('#heroPct'); if (hp) hp.textContent = pct + '%';
    [['#navBadge', 'nav-badge'], ['#mobileBadge', 'mt-badge']].forEach(function (pair) {
      var el = $(pair[0]); if (!el) return;
      el.hidden = st.wrong <= 0; el.textContent = st.wrong > 99 ? '99+' : String(st.wrong);
    });
    $$('.nav-link, .mt-btn').forEach(function (btn) {
      var active = btn.getAttribute('data-nav') === ui.view;
      btn.classList.toggle('is-active', active);
      if (active) btn.setAttribute('aria-current', 'page'); else btn.removeAttribute('aria-current');
    });
    var next = nextIncomplete(); var hs = $('#heroStart');
    if (hs) hs.innerHTML = next ? (st.completed ? '继续第 ' + (next.id + 1) + ' 讲 <span>→</span>' : '从第一课开始 <span>→</span>') : '去综合模拟 <span>→</span>';
  }
  function renderHome() {
    var st = statCards();
    var stats = [
      ['已学会', st.completed + ' / ' + D.topics.length, '讲义掌握进度'],
      ['已答题次', String(st.attempts), '含速测、专项与模拟'],
      ['平均掌握度', st.avg == null ? '—' : st.avg + '%', '按每次得分率统计'],
      ['待订正错题', String(st.wrong), '自动进入错因本']
    ];
    var hs = $('#homeStats');
    if (hs) hs.innerHTML = stats.map(function (s) { return '<div class="stat-card"><span class="s-label">' + esc(s[0]) + '</span><strong>' + esc(s[1]) + '</strong><small>' + esc(s[2]) + '</small></div>'; }).join('');
    var next = nextIncomplete(); var hn = $('#homeNext');
    if (hn) {
      if (next) {
        hn.innerHTML = '<div class="next-card"><div><div class="nc-kicker">NEXT UP · 建议先做</div><h3>' + esc(next.title) + '</h3><p>' + esc(next.plain) + ' · 建议 ' + next.minutes + ' 分钟</p></div><button class="cta primary" type="button" data-open-lesson="' + next.id + '">继续学习 →</button></div>';
      } else {
        hn.innerHTML = '<div class="next-card"><div><div class="nc-kicker">ALL CLEAR</div><h3>23 节讲义已全部标记为学会</h3><p>去综合模拟检验一下，再把错因本清一清。</p></div><button class="cta primary" type="button" data-nav="exam">去综合模拟 →</button></div>';
      }
    }
    var hc = $('#homeChapters');
    if (hc) hc.innerHTML = D.chapters.map(function (c) {
      var done = c.topics.filter(function (id) { return isCompleted(id); }).length;
      var pct = Math.round(done / Math.max(1, c.topics.length) * 100);
      var target = c.topics.find(function (id) { return !isCompleted(id); });
      if (target == null) target = c.topics[0] || 0;
      return '<button class="chapter-card" type="button" style="--ch:' + esc(c.color) + '" data-open-lesson="' + target + '">' +
        '<span class="chapter-top"><span class="chapter-glyph">' + esc(c.glyph) + '</span><span class="chapter-mini">' + c.topics.length + ' 节</span></span>' +
        '<span class="chapter-name">' + esc(c.name) + '</span>' +
        '<span class="chapter-sub">' + esc(c.label) + ' · ' + esc(c.subtitle) + '</span>' +
        '<span class="chapter-desc">' + esc(c.desc) + '</span>' +
        '<span class="chapter-bottom"><span class="chapter-prog"><i style="width:' + pct + '%"></i></span><span class="chapter-count">已学 ' + done + ' / ' + c.topics.length + '</span></span></button>';
    }).join('');
    var hw = $('#homeWeak'); if (hw) {
      var cc = causeCounts();
      if (!S.attempts.length) {
        hw.innerHTML = '<div class="weak-strip"><span>还没有答题记录。先读第 0 节，做一道随堂速测，系统就会开始记录你的薄弱点。</span><button class="cta ghost small" type="button" data-open-lesson="0">去第 0 节 →</button></div>';
      } else if (!cc.length) {
        hw.innerHTML = '<div class="weak-strip"><span>目前答过的题都对了，还没有错因记录。去综合模拟换一套题试试吧。</span><button class="cta ghost small" type="button" data-nav="exam">去综合模拟 →</button></div>';
      } else {
        var max = cc[0].count || 1;
        var top = cc.slice(0, 3).map(function (c) { return '<span class="weak-pill" style="--p:' + Math.round(c.count / max * 100) + '%">' + esc(c.cause) + ' <b>×' + c.count + '</b></span>'; }).join('');
        hw.innerHTML = '<div class="weak-strip"><span>最常出现的错因：</span>' + top + '<span style="margin-left:auto">到错因本里看针对建议。</span></div>';
      }
    }
    updateChrome();
  }
  function renderLecture() {
    if (!topicById.get(ui.lessonId)) ui.lessonId = firstIncompleteId();
    var t = topicById.get(ui.lessonId); if (!t) return;
    var c = chapterById.get(t.chapter);
    var completed = completedSet();
    var groups = D.chapters.map(function (ch) {
      var done = ch.topics.filter(function (id) { return isCompleted(id); }).length;
      var links = ch.topics.map(function (id) {
        var tt = topicById.get(id); var active = id === ui.lessonId; var ok = completed.has(id);
        return '<button type="button" class="lesson-nav-btn' + (active ? ' is-active' : '') + (ok ? ' is-done' : '') + '" data-open-lesson="' + id + '"' + (active ? ' aria-current="page"' : '') + '><span class="dot">' + (ok ? '✓' : String(id + 1).padStart(2, '0')) + '</span><span class="ln-title">' + esc(tt.title) + '</span></button>';
      }).join('');
      return '<div class="side-group"><div class="side-group-title"><span>' + esc(ch.label) + ' · ' + esc(ch.name) + '</span><span>' + done + '/' + ch.topics.length + '</span></div>' + links + '</div>';
    }).join('');
    var ll = $('#lessonList'); if (ll) ll.innerHTML = groups;
    var sel = $('#mobileLessonSelect');
    if (sel) {
      sel.innerHTML = D.chapters.map(function (ch) {
        return '<optgroup label="' + esc(ch.label + ' ' + ch.name) + '">' + ch.topics.map(function (id) { return '<option value="' + id + '">' + esc(topicById.get(id).title) + '</option>'; }).join('') + '</optgroup>';
      }).join('');
      sel.value = String(ui.lessonId);
    }
    var ds = D.diagrams[String(t.id)] || D.diagrams[t.id] || null;
    var head = '<div class="lesson-head"><div class="lesson-overline"><span class="lesson-number">' + esc(c.label) + ' · ' + esc(c.name) + '</span><span class="lesson-badge">第 ' + (t.id + 1) + ' / ' + D.topics.length + ' 讲</span></div>' +
      '<h2>' + esc(t.title) + '</h2>' +
      '<div class="lesson-plain"><span class="plain-label">人话版</span><span>' + esc(t.plain) + '</span></div>' +
      '<div class="lesson-meta-row"><span class="meta-pill">建议 ' + t.minutes + ' 分钟</span><span class="meta-pill">' + esc(t.reading) + '</span><span class="meta-pill">零基础友好</span>' + (ds ? '<span class="meta-pill">含 1 张图解</span>' : '') + '</div></div>';
    var done = isCompleted(t.id);
    var foot = '<div class="lesson-end"><button type="button" class="complete-btn' + (done ? ' is-done' : '') + '" data-action="toggle-complete">' + (done ? '✓ 已学会' : '标记本节已学会') + '</button><div class="lesson-pagers"><button type="button" class="cta ghost small" data-action="prev-lesson"' + (ui.lessonId <= 0 ? ' disabled' : '') + '>← 上一节</button><button type="button" class="cta ghost small" data-action="next-lesson"' + (ui.lessonId >= D.topics.length - 1 ? ' disabled' : '') + '>下一节 →</button></div></div>';
    var paper = $('#lessonPaper');
    if (paper) {
      paper.innerHTML = head + (ds ? ds.html : '') + t.html + foot;
      var figs = $$('.svg-figure', paper);
      figs.forEach(function (f) { renderMath(f); });
    }
    var lp = $('#lessonCounter');
    if (lp) lp.innerHTML = '已掌握 <b>' + completed.size + '</b> / ' + D.topics.length + ' 节<br>当前：<b>' + esc(t.title) + '</b>';
    var mp = $('#mobilePrev'), mn = $('#mobileNext');
    if (mp) mp.disabled = ui.lessonId <= 0;
    if (mn) mn.disabled = ui.lessonId >= D.topics.length - 1;
    renderQuick();
    updateChrome();
  }
  function renderQuick() {
    var t = topicById.get(ui.lessonId); var q = currentQuickQ(); var root = $('#lessonQuick'); if (!root || !t || !q) return;
    var rec = S.quick[t.id];
    var given = rec ? rec.given : (ui.quickDraft[t.id] || []);
    var result = rec ? rec.result : null;
    var html = '<div class="quick-head"><div><span class="kicker">QUICK CHECK</span><h3>学完别急着走 · 随堂一题</h3><p>先自己写出答案，再点提交。答对会自动把本节标记为已学会。</p></div><span class="quick-badge">1 题 · 约 2 分钟</span></div>';
    html += questionCardHtml(q, { scope: 'quick', uid: 'quick-' + t.id, given: given, result: result, showTopic: false });
    html += '<div class="quick-actions">';
    if (rec) {
      html += '<button type="button" class="cta ghost small" data-action="reset-quick">再试一次</button>';
      if (rec.result.correct) html += '<button type="button" class="cta primary small" data-action="next-lesson">下一节 →</button>';
    } else {
      html += '<button type="button" class="cta primary" data-action="submit-quick">提交本题，查看诊断</button>';
    }
    html += '</div>';
    root.innerHTML = html;
    renderMath(root);
  }
  function goLesson(id) { if (id < 0 || id >= D.topics.length) return; ui.lessonId = id; navigate('lecture', { lessonId: id }); }
  function toggleComplete() {
    var id = ui.lessonId; var i = S.completed.indexOf(id);
    if (i >= 0) { S.completed.splice(i, 1); toast('已取消本节“学会”标记。'); }
    else { S.completed.push(id); toast('已标记为学会。', 'ok'); }
    saveState(); renderLecture(); renderHome(); updateChrome();
  }

  function sameQids(a, b) {
    if (!a || !b || a.length !== b.length) return false;
    var A = a.map(function (x) { return x.qid; }).sort(); var B = b.map(function (x) { return x.qid; }).sort();
    return A.every(function (x, i) { return x === B[i]; });
  }
  function buildPractice(kind, chapter) {
    var items = [];
    if (kind === 'mixed') {
      ['single', 'multi', 'judge', 'fill', 'big'].forEach(function (ty) {
        var q = pickOne(shuffle(bank.filter(function (x) { return x.type === ty; })).slice(0, 1));
        if (q) items.push(q);
      });
      return { kind: 'mixed', chapter: null, items: items, answers: {}, submitted: false, results: null };
    }
    var pool = bank.filter(function (q) { return q.chapter === chapter; });
    var choicePool = shuffle(pool.filter(function (q) { return q.type === 'single' || q.type === 'multi'; }));
    var choices = choicePool.slice(0, 2);
    var judge = shuffle(pool.filter(function (q) { return q.type === 'judge'; })).slice(0, 1);
    var fill = shuffle(pool.filter(function (q) { return q.type === 'fill'; })).slice(0, 1);
    var big = shuffle(pool.filter(function (q) { return q.type === 'big'; })).slice(0, 1);
    items = choices.concat(judge, fill, big);
    if (items.length < 5) {
      var used = new Set(items.map(function (q) { return q.id; }));
      shuffle(pool).forEach(function (q) { if (items.length < 5 && !used.has(q.id)) { used.add(q.id); items.push(q); } });
    }
    return { kind: 'chapter', chapter: chapter, items: items, answers: {}, submitted: false, results: null };
  }
  function newPractice(kind, chapter, avoid) {
    var p = null;
    for (var i = 0; i < 12; i++) {
      p = buildPractice(kind, chapter);
      if (!avoid || !sameQids(avoid, p.items)) break;
    }
    if (!p) return;
    p.uid = 'p' + Date.now() + Math.floor(Math.random() * 999);
    ui.practice = p;
    navigate('practice');
  }
  function startMixedPractice() { newPractice('mixed', null, ui.practice && ui.practice.kind === 'mixed' ? ui.practice.items : null); }
  function startChapterPractice(ch) { newPractice('chapter', ch, ui.practice && ui.practice.kind === 'chapter' && ui.practice.chapter === ch ? ui.practice.items : null); }
  function startSingleQuestion(qid) {
    var q = qById.get(qid); if (!q) return;
    ui.practice = { uid: 'single' + Date.now(), kind: 'single', chapter: q.chapter, items: [q], answers: {}, submitted: false, results: null };
    navigate('practice');
  }
  function submitPractice() {
    var p = ui.practice; if (!p || p.submitted) return;
    p.results = p.items.map(function (q) {
      var given = p.answers[q.id] || []; var res = gradeQuestion(q, given); recordOutcome(q, 'practice', given, res);
      return { qid: q.id, given: given, result: res };
    });
    p.submitted = true; p.submittedAt = Date.now(); saveState(); renderCurrentView(); updateChrome();
    var avg = Math.round(p.results.reduce(function (s, r) { return s + r.result.score; }, 0) / p.results.length * 100);
    toast('已判分：掌握度 ' + avg + '%。错题自动进入错因本。', avg >= 80 ? 'ok' : '');
  }
  function renderPractice() {
    var body = $('#practiceBody'); if (!body) return;
    if (!ui.practice) {
      var cards = [];
      cards.push('<button type="button" class="practice-chapter" data-action="start-mixed"><span class="pc-num">RANDOM MIX · 5 题</span><span class="pc-title">全书混合专项</span><span class="pc-desc">每次从全书随机抽：单选、多选、判断、填空、大题各 1 道，适合快速热身。</span><span class="pc-foot"><span>题型全覆盖 · 每次不同</span><span class="pc-arrow">→</span></span></button>');
      D.chapters.filter(function (c) { return c.id >= 1 && c.id <= 6; }).forEach(function (c) {
        var cnt = bank.filter(function (q) { return q.chapter === c.id; }).length;
        cards.push('<button type="button" class="practice-chapter" data-practice-chapter="' + c.id + '"><span class="pc-num">' + esc(c.label) + ' · 5 题</span><span class="pc-title">' + esc(c.name) + '</span><span class="pc-desc">' + esc(c.subtitle) + '。2 道选择题 + 判断 + 填空 + 大题。</span><span class="pc-foot"><span>章节题库 ' + cnt + ' 题</span><span class="pc-arrow">→</span></span></button>');
      });
      body.innerHTML = '<div class="practice-note"><span>✎</span><div><b>推荐练法：</b>读完一节后先做「随堂速测」；确认懂了，再做本章 5 题专项卷。做错后系统会记录错因，不需要你自己数错题。</div></div><div class="practice-chapters">' + cards.join('') + '</div>';
      renderMath(body); return;
    }
    var p = ui.practice;
    var title = p.kind === 'mixed' ? '全书混合专项卷' : (p.kind === 'single' ? '错题重做 · 单题' : (chapterById.get(p.chapter).label + ' · ' + chapterById.get(p.chapter).name + ' 专项卷'));
    var meta = p.kind === 'single' ? '只练这一道 · 自动判分' : (p.kind === 'mixed' ? '5 题 · 单选/多选/判断/填空/大题各 1 道' : '5 题 · 选择题 2 道 + 判断 + 填空 + 大题');
    var html = '<div class="quiz-toolbar"><div><strong>' + esc(title) + '</strong><div class="qt-meta">' + esc(meta) + ' · 提交后自动判分</div></div><div class="qt-actions">';
    if (!p.submitted) html += '<button type="button" class="cta primary small" data-action="submit-practice">提交并自动判分</button>';
    if (p.kind !== 'single') html += '<button type="button" class="cta ghost small" data-action="practice-new">换一套</button>';
    html += '<button type="button" class="cta ghost small" data-action="practice-back">' + (p.kind === 'single' ? '返回错因本' : '返回专项首页') + '</button></div></div>';
    if (p.submitted) {
      var full = p.results.filter(function (r) { return r.result.correct; }).length;
      var avg = Math.round(p.results.reduce(function (s, r) { return s + r.result.score; }, 0) / p.results.length * 100);
      html += '<div class="quiz-score"><div class="num">' + avg + '%</div><div><h3>' + (avg >= 80 ? '这一组掌握得不错' : avg >= 60 ? '基本会做，还要补漏' : '先把错因逐条弄懂') + '</h3><p>' + (p.kind === 'single' ? '做完这一题，可以回错因本看看是否已订正。' : '错题已经自动进入错因本；点“换一套”可以再抽一组。') + '</p></div><div class="qs-detail">全对 ' + full + ' / ' + p.items.length + ' 题<br>按得分率计算掌握度</div></div>';
    }
    html += p.items.map(function (q, i) {
      var given = p.results ? p.results[i].given : (p.answers[q.id] || []);
      var result = p.results ? p.results[i].result : null;
      return questionCardHtml(q, { scope: 'practice', uid: p.uid + '-' + i, given: given, result: result, index: i, points: null });
    }).join('');
    if (!p.submitted) html += '<div class="quick-actions"><button type="button" class="cta primary" data-action="submit-practice">提交并自动判分</button><span class="page-aside">可以先在纸上写完整过程，再填最终结果。</span></div>';
    if (p.submitted) html += '<div class="quick-actions"><button type="button" class="cta ghost small" data-action="practice-back">返回专项首页</button><button type="button" class="cta ghost small" data-nav="mistakes">去错因本看诊断 →</button></div>';
    body.innerHTML = html; renderMath(body);
  }

  function makeExam(avoidIds) {
    var avoid = new Set(avoidIds || []); var used = new Set(); var items = [];
    (D.examSpec.slots || []).forEach(function (slot) {
      var pool = bank.filter(function (q) {
        if (q.type !== slot.type) return false;
        if (slot.chapter != null && q.chapter !== slot.chapter) return false;
        if (slot.chapters && slot.chapters.indexOf(q.chapter) < 0) return false;
        if (slot.bigKind && q.bigKind !== slot.bigKind) return false;
        return true;
      });
      var pref = pool.filter(function (q) { return !used.has(q.id) && !avoid.has(q.id); });
      if (!pref.length) pref = pool.filter(function (q) { return !used.has(q.id); });
      if (!pref.length) pref = pool;
      var q = pickOne(pref); if (!q) return;
      used.add(q.id); items.push({ qid: q.id, points: slot.points, type: q.type, bigKind: q.bigKind || null });
    });
    return { items: items, answers: {}, started: false, startedAt: null, deadline: null, submitted: false, results: null, uid: 'exam' + Date.now() };
  }
  function saveLastExam() { if (!ui.exam) return; S.lastExamIds = ui.exam.items.map(function (x) { return x.qid; }); saveState(); }
  function initExam() {
    ui.exam = makeExam(S.lastExamIds || []); saveLastExam();
  }
  function stopExamTimer() { if (examTimer) { clearInterval(examTimer); examTimer = null; } }
  function tickExam() {
    if (!ui.exam || !ui.exam.started || ui.exam.submitted) { stopExamTimer(); return; }
    var ms = Math.max(0, ui.exam.deadline - Date.now());
    var el = $('#examTimer'); if (el) el.textContent = formatTime(ms);
    if (!ms) submitExam(true);
  }
  function startExamTimer() { stopExamTimer(); examTimer = setInterval(tickExam, 1000); tickExam(); }
  function startExam() {
    if (!ui.exam || ui.exam.started || ui.exam.submitted) return;
    ui.exam.started = true; ui.exam.startedAt = Date.now(); ui.exam.deadline = ui.exam.startedAt + D.examSpec.minutes * 60000;
    startExamTimer(); renderCurrentView(); updateChrome();
  }
  function newExam() {
    if (ui.exam && ui.exam.started && !ui.exam.submitted && !window.confirm('这一套还没交卷。换一套会丢掉当前作答，确定换吗？')) return;
    stopExamTimer();
    ui.exam = makeExam(ui.exam ? ui.exam.items.map(function (x) { return x.qid; }) : []);
    saveLastExam(); renderCurrentView(); updateChrome(); toast('已换一套新题。');
  }
  function submitExam(auto) {
    var e = ui.exam; if (!e || e.submitted) return;
    e.results = e.items.map(function (it) {
      var q = qById.get(it.qid); var given = e.answers[it.qid] || []; var res = gradeQuestion(q, given);
      recordOutcome(q, 'exam', given, res); return { qid: it.qid, given: given, result: res };
    });
    e.submitted = true; e.submittedAt = Date.now(); stopExamTimer(); saveState();
    if (ui.view === 'exam') { renderCurrentView(); updateChrome(); } else updateChrome();
    toast(auto ? '时间到，已自动交卷并完成错因分析。' : '已交卷，分数和错因分析已生成。', 'ok');
  }
  function examGroupTitle(type) {
    return { single: '一、单项选择题', multi: '二、多项选择题', judge: '三、判断题', fill: '四、填空题', big: '五、解答与证明题' }[type] || '题目';
  }
  function renderExam() {
    var body = $('#examBody'); if (!body) return;
    if (!ui.exam) initExam();
    var e = ui.exam;
    if (!e.started) {
      var counts = { single: 0, multi: 0, judge: 0, fill: 0, big: 0 }; e.items.forEach(function (it) { counts[it.type] = (counts[it.type] || 0) + 1; });
      body.innerHTML = '<div class="exam-intro"><div class="kicker">RANDOM MOCK · 随机组卷</div><h2>综合模拟卷</h2><p>从 ' + bank.length + ' 道题库中随机抽 12 题：6 道单选、1 道多选、1 道判断、2 道填空、2 道大题。满分 100 分，建议限时 60 分钟。</p><div class="exam-rules"><div class="exam-rule"><b>选择 + 判断：' + (counts.single + counts.multi + counts.judge) + ' 题</b>单选、多选、判断都覆盖</div><div class="exam-rule"><b>填空 + 大题：' + (counts.fill + counts.big) + ' 题</b>大题按空给分，步骤写在纸上</div><div class="exam-rule"><b>自动诊断</b>交卷后逐题判分并分析错因</div></div><div class="exam-intro-actions"><button type="button" class="cta orange" data-action="start-exam">开始答题，启动 60 分钟计时</button><button type="button" class="cta ghost-light" data-action="new-exam">换一套题</button></div><div class="exam-note">刷新页面也会换一套新题；当前这套的作答和计时不会保留。计时到 0 会自动交卷。</div></div>';
      renderMath(body); return;
    }
    if (!e.submitted) {
      var html = '<div class="exam-bar"><div class="eb-left"><strong>综合模拟卷</strong><span>已答 <b id="examAnswered">0</b> / ' + e.items.length + '</span><span class="timer-pill" id="examTimer">' + formatTime(e.deadline - Date.now()) + '</span></div><div class="eb-right"><button type="button" class="cta orange small" data-action="submit-exam">交卷并判分</button><button type="button" class="cta ghost small" data-action="new-exam">换一套</button></div></div>';
      html += '<div class="exam-paper">';
      ['single', 'multi', 'judge', 'fill', 'big'].forEach(function (ty) {
        var subset = e.items.filter(function (it) { return it.type === ty; }); if (!subset.length) return;
        var pts = subset.reduce(function (s, it) { return s + it.points; }, 0);
        html += '<h3 class="exam-section-title">' + examGroupTitle(ty) + ' <small>' + subset.length + ' 题 · ' + pts + ' 分</small></h3>';
        subset.forEach(function (it) {
          var idx = e.items.indexOf(it); var q = qById.get(it.qid);
          html += questionCardHtml(q, { scope: 'exam', uid: e.uid + '-' + idx, given: e.answers[it.qid] || [], result: null, index: idx, points: it.points, showTopic: false });
        });
      });
      html += '</div><div class="quick-actions"><button type="button" class="cta primary" data-action="submit-exam">交卷并自动判分</button><span class="page-aside">交卷后会锁定答案，并显示每题解析和错因。</span></div>';
      body.innerHTML = html; renderMath(body);
      updateExamAnswered(); tickExam(); return;
    }
    var totalPoints = e.items.reduce(function (s, it) { return s + it.points; }, 0) || 100;
    var earned = e.items.reduce(function (s, it, i) { return s + e.results[i].result.score * it.points; }, 0);
    var score = Math.round(earned * 10) / 10;
    var full = e.results.filter(function (r) { return r.result.correct; }).length;
    var byType = {};
    e.items.forEach(function (it, i) { if (!byType[it.type]) byType[it.type] = { ok: 0, n: 0 }; byType[it.type].n++; if (e.results[i].result.correct) byType[it.type].ok++; });
    var causes = {};
    e.results.forEach(function (r) { r.result.causes.forEach(function (c) { causes[c.cause] = (causes[c.cause] || 0) + 1; }); });
    var topCauses = Object.keys(causes).sort(function (a, b) { return causes[b] - causes[a]; }).slice(0, 4);
    var resClass = score >= 60 ? 'exam-result cool' : 'exam-result';
    var html2 = '<div class="' + resClass + '"><div class="kicker">MOCK REPORT · 模拟卷报告</div><h2>' + (score >= 85 ? '稳，基础很扎实' : score >= 60 ? '过关了，再补两个漏洞' : '别慌，先把错因看明白') + '</h2><p>错题已经自动进入错因本；解析会对照你选的选项和填的答案给出提示。</p><div class="result-main"><div class="score-big">' + score + '<small> / ' + totalPoints + '</small></div><div class="rm-text">全对 ' + full + ' / ' + e.items.length + ' 题。选择与判断看结论，填空与大题按空计分，所以部分正确的题也会有分数。</div></div><div class="result-metrics">';
    ['single', 'multi', 'judge', 'fill', 'big'].forEach(function (ty) { var c = byType[ty]; if (c) html2 += '<div class="result-metric"><b>' + c.ok + ' / ' + c.n + '</b>' + typeLabel({ type: ty }) + '全对</div>'; });
    html2 += '</div>';
    if (topCauses.length) html2 += '<div class="exam-summary-strip" style="margin-top:14px">' + topCauses.map(function (c) { return '<span class="weak-pill" style="--p:60%">' + esc(c) + ' <b>×' + causes[c] + '</b></span>'; }).join('') + '</div>';
    html2 += '<div class="result-actions"><button type="button" class="cta light" data-action="new-exam">换一套新题</button><button type="button" class="cta ghost-light" data-nav="mistakes">去错因本复盘 →</button></div></div>';
    html2 += '<div class="exam-summary-strip"><span class="q-pill">共 12 题</span><span class="q-pill">满分 ' + totalPoints + '</span><span class="q-pill">已交卷</span><span class="q-pill">错题已记录</span></div>';
    ['single', 'multi', 'judge', 'fill', 'big'].forEach(function (ty) {
      var subset = e.items.filter(function (it) { return it.type === ty; }); if (!subset.length) return;
      html2 += '<h3 class="exam-section-title">' + examGroupTitle(ty) + ' <small>' + subset.length + ' 题</small></h3>';
      subset.forEach(function (it) {
        var idx = e.items.indexOf(it); var q = qById.get(it.qid); var rr = e.results[idx];
        html2 += questionCardHtml(q, { scope: 'exam', uid: e.uid + '-' + idx, given: rr.given, result: rr.result, index: idx, points: it.points, showTopic: true });
      });
    });
    body.innerHTML = html2; renderMath(body);
  }

  function exportState() {
    var payload = { exportedAt: new Date().toISOString(), course: D.title, completed: S.completed.map(function (id) { return topicById.get(id) ? topicById.get(id).title : id; }), attempts: S.attempts, mistakes: S.mistakes, quick: S.quick };
    var blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json;charset=utf-8' });
    var a = document.createElement('a'); var url = URL.createObjectURL(blob); a.href = url;
    var d = new Date(); var stamp = d.getFullYear() + String(d.getMonth() + 1).padStart(2, '0') + String(d.getDate()).padStart(2, '0');
    a.download = '线性代数-学习记录-' + stamp + '.json'; document.body.appendChild(a); a.click(); a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 1000); toast('已生成学习记录下载。', 'ok');
  }
  function clearAllState() {
    if (!window.confirm('清除这这台设备上的学习进度、答题、错题和自评记录？此操作不可恢复。')) return;
    stopExamTimer(); S = freshState(); ui.practice = null; ui.quickDraft = {}; ui.lessonId = 0; ui.exam = makeExam([]); saveLastExam(); saveState();
    renderCurrentView(); updateChrome(); toast('本机学习记录已清空。');
  }
  function renderMistakes() {
    var body = $('#mistakesBody'); if (!body) return;
    var st = statCards(); var cc = causeCounts(); var cm = chapterMastery().filter(function (x) { return x.chapter.id <= 6; });
    var metricCards = [['已答题次', String(st.attempts), '速测 / 专项 / 模拟都计入'], ['平均掌握度', st.avg == null ? '—' : st.avg + '%', '按每次得分率平均'], ['待订正', String(st.wrong), '仍未做对的错题'], ['已订正', String(st.solved), '后来重新答对']];
    var html = '<div class="stat-row">' + metricCards.map(function (s) { return '<div class="stat-card"><span class="s-label">' + s[0] + '</span><strong>' + s[1] + '</strong><small>' + s[2] + '</small></div>'; }).join('') + '</div>';
    html += '<div class="mistake-hero"><section class="mistake-panel"><h3>最常出现的错因</h3>';
    if (cc.length) {
      var max = cc[0].count || 1;
      html += '<div class="cause-bars">' + cc.slice(0, 6).map(function (c) { return '<div class="cause-row"><span>' + esc(c.cause) + '</span><span class="cb-track"><i style="width:' + Math.max(4, Math.round(c.count / max * 100)) + '%"></i></span><b>' + c.count + '</b></div>'; }).join('') + '</div><p style="margin:11px 0 0;color:#859092;font-size:11.5px">自动诊断来自选项错因、常见误答和答案模式匹配；不是对你能力的定性评价。</p>';
    } else {
      html += '<div class="empty-state" style="padding:22px 16px"><div class="es-mark">✓</div><h3>暂时没有错因记录</h3><p>做一点题，系统就会在这里显示“错得最多的原因”。</p></div>';
    }
    html += '</section><section class="mistake-panel"><h3>各章掌握度</h3><div class="chapter-mastery">';
    cm.forEach(function (x) {
      var label = x.pct == null ? '未练' : x.pct + '%';
      html += '<div class="mastery-row"><span>' + esc(x.chapter.label + ' ' + x.chapter.name) + '</span><span class="mr-track"><i style="width:' + (x.pct || 0) + '%"></i></span><b>' + label + '</b></div>';
    });
    html += '</div><p style="margin:11px 0 0;color:#859092;font-size:11.5px">按每次作答的得分率计算；重复练习会更新统计。</p></section></div>';
    var mkeys = Object.keys(S.mistakes).sort(function (a, b) { return (S.mistakes[b].lastAt || 0) - (S.mistakes[a].lastAt || 0); });
    html += '<div class="mistake-tools"><div><span class="kicker" style="display:inline-block;margin:0 7px 0 0">ERROR BOOK</span><strong style="font-family:var(--serif);font-size:22px;color:var(--navy)">错题本</strong> <span style="font-size:12px;color:var(--muted)">共 ' + mkeys.length + ' 道</span></div><span class="spacer"></span><button type="button" class="cta ghost small" data-action="export-state">导出学习记录</button><button type="button" class="cta ghost small" data-action="clear-state">清空本机记录</button></div>';
    if (!mkeys.length) {
      html += '<div class="empty-state"><div class="es-mark">∅</div><h3>还没有错题</h3><p>去读一节讲义，做一道随堂速测；或者直接做一套 12 题模拟卷，系统会自动收集错题和错因。</p><button type="button" class="cta primary" data-nav="practice">去做专项练习</button></div>';
    } else {
      html += mkeys.map(function (qid, idx) {
        var q = qById.get(qid); if (!q) return '';
        var m = S.mistakes[qid] || {};
        var given = Array.isArray(m.given) ? m.given : [];
        var res = gradeQuestion(q, given);
        var causeStrs = (m.causes || res.causes || []).map(function (c) { return '<span class="q-pill">' + esc(c.cause) + '</span>'; }).join('');
        var status = m.solved ? '已订正' : '待订正';
        var ch = chapterById.get(q.chapter);
        var label = '错题 ' + (idx + 1) + ' · ' + (ch ? ch.label + ' ' + ch.name : '') + ' · 错 ' + (m.count || 1) + ' 次';
        return '<details class="mistake-item"' + (idx === 0 ? ' open' : '') + '><summary><span class="q-pill">' + status + '</span><span class="mi-title">' + esc(label) + ' ' + causeStrs + '</span><span class="mi-caret">›</span></summary><div class="mi-body">' +
          questionCardHtml(q, { scope: 'display', uid: 'mistake-' + q.id, given: given, result: res, showTopic: true }) +
          '<div class="mi-actions"><button type="button" class="cta primary small" data-action="retry-question" data-qid="' + q.id + '">重做此题</button>' +
          '<button type="button" class="cta ghost small" data-action="mark-solved" data-qid="' + q.id + '">' + (m.solved ? '标记为待订正' : '标记已订正') + '</button>' +
          (q.topics && q.topics.length ? '<button type="button" class="cta ghost small" data-open-lesson="' + q.topics[0] + '">回看讲义</button>' : '') +
          '</div></div></details>';
      }).join('');
    }
    body.innerHTML = html; renderMath(body);
  }
  function renderCurrentView() {
    if (ui.view === 'home') renderHome();
    else if (ui.view === 'lecture') renderLecture();
    else if (ui.view === 'practice') renderPractice();
    else if (ui.view === 'exam') renderExam();
    else if (ui.view === 'mistakes') renderMistakes();
  }
  function hashFor(view, opts) {
    if (view === 'lecture') return '#lecture/' + (opts && opts.lessonId != null ? opts.lessonId : ui.lessonId);
    return '#' + view;
  }
  function navigate(view, opts) {
    if (view === 'lecture' && opts && opts.lessonId != null) ui.lessonId = opts.lessonId;
    var h = hashFor(view, opts);
    if (location.hash === h) applyRoute(); else location.hash = h;
  }
  function applyRoute() {
    var raw = location.hash.replace(/^#/, '') || 'home';
    var parts = raw.split('/'); var view = parts[0];
    if (['home', 'lecture', 'practice', 'exam', 'mistakes'].indexOf(view) < 0) view = 'home';
    if (view === 'lecture' && parts[1] != null && /^\d+$/.test(parts[1])) { var n = Number(parts[1]); if (n >= 0 && n < D.topics.length) ui.lessonId = n; }
    ui.view = view;
    ['home', 'lecture', 'practice', 'exam', 'mistakes'].forEach(function (v) { var el = $('#view-' + v); if (el) el.hidden = v !== view; });
    renderCurrentView(); updateChrome(); window.scrollTo({ top: 0, behavior: 'auto' });
  }
  function handleAction(el) {
    var action = el.getAttribute('data-action');
    if (action === 'start-next') { var n = nextIncomplete(); if (n) { ui.lessonId = n.id; navigate('lecture', { lessonId: n.id }); } else navigate('exam'); return; }
    if (action === 'toggle-complete') { toggleComplete(); return; }
    if (action === 'prev-lesson') { goLesson(ui.lessonId - 1); return; }
    if (action === 'next-lesson') { goLesson(ui.lessonId + 1); return; }
    if (action === 'submit-quick') { submitQuick(); return; }
    if (action === 'reset-quick') { resetQuick(); return; }
    if (action === 'start-mixed') { startMixedPractice(); return; }
    if (action === 'submit-practice') { submitPractice(); return; }
    if (action === 'practice-new') { var p = ui.practice; if (!p) return; newPractice(p.kind, p.chapter, p.items); return; }
    if (action === 'practice-back') { if (ui.practice && ui.practice.kind === 'single') { navigate('mistakes'); } else { ui.practice = null; if (ui.view === 'practice') { renderCurrentView(); updateChrome(); } else navigate('practice'); } return; }
    if (action === 'start-exam') { startExam(); return; }
    if (action === 'submit-exam') { if (window.confirm('交卷后会锁定答案，并显示分数、解析和错因。确定交卷吗？')) submitExam(false); return; }
    if (action === 'new-exam') { newExam(); return; }
    if (action === 'retry-question') { startSingleQuestion(el.getAttribute('data-qid')); return; }
    if (action === 'mark-solved') {
      var qid = el.getAttribute('data-qid'); var m = S.mistakes[qid]; if (!m) return;
      m.solved = !m.solved; saveState(); renderCurrentView(); updateChrome(); toast(m.solved ? '已标记为订正。' : '已标记为待订正。', m.solved ? 'ok' : ''); return;
    }
    if (action === 'export-state') { exportState(); return; }
    if (action === 'clear-state') { clearAllState(); return; }
  }
  function handleClick(e) {
    var el;
    el = e.target.closest('[data-nav]'); if (el) { e.preventDefault(); navigate(el.getAttribute('data-nav')); return; }
    el = e.target.closest('[data-open-lesson]'); if (el) { e.preventDefault(); var id = Number(el.getAttribute('data-open-lesson')); if (isFinite(id)) { ui.lessonId = id; navigate('lecture', { lessonId: id }); } return; }
    el = e.target.closest('[data-practice-chapter]'); if (el) { e.preventDefault(); startChapterPractice(Number(el.getAttribute('data-practice-chapter'))); return; }
    el = e.target.closest('[data-action]'); if (el) { e.preventDefault(); handleAction(el); return; }
  }
  function handleDraft(e) {
    if (!e.target || !e.target.matches) return;
    if (!e.target.matches('input')) return;
    var box = e.target.closest('.q-card[data-scope]'); if (box) captureDraft(box);
  }
  function bindStaticEvents() {
    document.addEventListener('click', handleClick);
    document.addEventListener('input', handleDraft);
    document.addEventListener('change', handleDraft);
    window.addEventListener('hashchange', applyRoute);
    var mp = $('#mobilePrev'), mn = $('#mobileNext'), ms = $('#mobileLessonSelect');
    if (mp) mp.addEventListener('click', function () { goLesson(ui.lessonId - 1); });
    if (mn) mn.addEventListener('click', function () { goLesson(ui.lessonId + 1); });
    if (ms) ms.addEventListener('change', function () { goLesson(Number(ms.value)); });
  }
  function init() {
    bindStaticEvents(); initExam();
    if (!location.hash) { history.replaceState(null, '', '#home'); }
    applyRoute();
  }
  init();
})();
