/* =========================================================
   app.js — 화면 전환, 설문, 결과 계산, 공유
   PRODUCTS / CATEGORIES / LABELS 등은 data.js에 있어요.
   ========================================================= */
const $ = id => document.getElementById(id);
const form = $("quiz");
const QUESTIONS = ["size", "budget", "use", "move"];

/* 추천 매트리스 크기 */
function bedSize(a) {
  if (a.size === "s") return { value: "싱글", sub: "폭 약 100cm" };
  if (a.size === "unknown") return { value: "슈퍼싱글", sub: "방을 재 보고 확정" };
  return { value: "슈퍼싱글", sub: "폭 약 110cm" };
}

/* 공부 위주면 책상·의자도 첫날로, 아니면 나중으로 */
function isFirstDay(cat, a) {
  if (a.use === "study" && (cat.key === "책상" || cat.key === "의자")) return true;
  return cat.firstDay;
}

function scoreOf(p, a) {
  let s = 0;
  for (const [q, table] of Object.entries(p.score || {})) s += table[a[q]] || 0;
  return s;
}

/* 이 상품을 고른 이유: 점수를 가장 많이 준 답 1~2개 */
function becauseOf(p, a) {
  const parts = Object.entries(p.score || {})
    .map(([q, table]) => ({ q, pts: table[a[q]] || 0 }))
    .filter(x => x.pts > 0)
    .sort((x, y) => y.pts - x.pts)
    .slice(0, 2)
    .map(x => REASON[x.q][a[x.q]]);
  return parts.length ? parts.join(", ") : "가장 무난한 선택이라서";
}

function picksFor(category, a) {
  return PRODUCTS
    .filter(p => p.category === category)
    .map(p => Object.assign({}, p, { s: scoreOf(p, a) }))
    .sort((x, y) => y.s - x.s);
}

function dateText(iso) {
  if (!iso) return "";
  const [, m, d] = iso.split("-").map(Number);
  return `${m}월 ${d}일`;
}

function priceText(p) {
  if (p.price == null) return "가격 조사 중";
  const note = p.priceNote ? ` · ${p.priceNote}` : "";
  return `${p.price.toLocaleString("ko-KR")}원${note}`;
}

/* 가격을 확인한 지 30일이 넘었는지 */
function isStale(iso) {
  if (!iso) return false;
  const days = (Date.now() - new Date(iso + "T00:00:00").getTime()) / 86400000;
  return days > 30;
}

function priceMetaText(p) {
  if (p.price == null) return "";
  const stale = isStale(p.checkedAt) ? ` <span class="price-stale">· 가격 확인이 오래됐어요</span>` : "";
  return `${dateText(p.checkedAt)} 기준 · 실제 가격은 쿠팡에서 확인${stale}`;
}

/* 방문자 숫자 도구(GoatCounter)에 이벤트 기록. 도구가 없거나 막혀 있어도 사이트는 그대로 작동해요 */
function track(path, title) {
  try {
    if (window.goatcounter && window.goatcounter.count) {
      window.goatcounter.count({ path, title, event: true });
    }
  } catch (err) { /* 무시 */ }
}

/* 예산 안에서 고를 수 있는 상품이 하나도 없으면, 점수 1위 대신 가장 싼 상품을 보여줘요 */
function chooseBest(list, alloc) {
  const priced = list.filter(p => p.price != null);
  const allOverBudget = priced.length > 0 && priced.every(p => p.price > alloc * 10000);
  if (allOverBudget) {
    const cheapest = priced.slice().sort((x, y) => x.price - y.price)[0];
    return { best: cheapest, rest: list.filter(p => p.id !== cheapest.id), allOverBudget };
  }
  return { best: list[0], rest: list.slice(1), allOverBudget };
}

/* 카테고리 목록의 실제 상품 가격 합계 (고정 비율 추정이 아니라 실제로 뽑힌 상품 가격 기준) */
function realTotal(cats, a, total) {
  const split = BUDGET_SPLIT[a.use];
  let sum = 0, hasUnknown = false;
  for (const cat of cats) {
    const list = picksFor(cat.key, a);
    if (list.length === 0) { hasUnknown = true; continue; }
    const alloc = Math.round(total * split[cat.budgetKey] / 100);
    const { best } = chooseBest(list, alloc);
    if (best.price == null) { hasUnknown = true; continue; }
    sum += best.price;
  }
  return { sum, hasUnknown };
}

function slotHTML(cat, a, total) {
  const alloc = Math.round(total * BUDGET_SPLIT[a.use][cat.budgetKey] / 100);
  const head = `
    <div class="slot-head">
      <span class="cat">${cat.key}</span>
      <span class="alloc">배정 예산 <b>${alloc}만 원</b></span>
    </div>`;

  const list = picksFor(cat.key, a);
  if (list.length === 0) {
    return `<div class="slot pending">${head}
      <div class="pick">검증한 상품을 준비하고 있어요. 지금 직접 찾는다면 ${alloc}만 원 안에서 리뷰 많은 상품부터 보세요.</div>
    </div>`;
  }

  const { best, rest, allOverBudget } = chooseBest(list, alloc);
  const over = best.price != null && best.price > alloc * 10000;
  const overText = allOverBudget
    ? `예산보다 ${(best.price - alloc * 10000).toLocaleString("ko-KR")}원 넘어요`
    : "배정 예산보다 조금 높아요";
  const badgeText = allOverBudget ? "예산 안에서 가장 싼 선택" : "나에게 가장 맞음";
  const becauseText = allOverBudget
    ? "예산 안에서 고를 수 있는 상품이 없어서, 가장 저렴한 상품을 보여드려요."
    : `<b>${becauseOf(best, a)}</b> 골랐어요.`;
  const tags = [
    best.folding ? '<span class="tag ok">접이식</span>' : "",
    best.easyMove ? '<span class="tag ok">이사 쉬움</span>' : "",
    ...best.tags.map(t => `<span class="tag">${t}</span>`)
  ].join("");

  const alts = rest.slice(0, 2).map(p => `
    <div class="alt">
      <div>
        <div class="role">${p.role} 대안</div>
        <div class="name">${p.name}</div>
        <div class="why">${priceText(p)}${p.price != null ? ` <span class="price-note">· ${priceMetaText(p)}</span>` : ""}</div>
        <div class="why">${p.why}</div>
      </div>
      <a href="${p.link || "#"}" class="${p.link ? "" : "disabled"}" target="_blank" rel="sponsored noopener">${p.link ? "보기" : "준비 중"}</a>
    </div>`).join("");

  const thumb = best.image
    ? `<img class="thumb" src="${best.image}" alt="${best.name}">`
    : `<div class="thumb">사진</div>`;

  return `<div class="slot">${head}
    <div class="pick">
      <div class="pick-top">
        ${thumb}
        <div>
          <span class="badge">${badgeText}</span>
          <h4>${best.name}</h4>
          <div class="price">${priceText(best)}${over ? ` · <span class="price-warn">${overText}</span>` : ""}</div>
          ${best.price != null ? `<div class="price-note">${priceMetaText(best)}</div>` : ""}
        </div>
      </div>
      <p class="because">${becauseText} ${best.why}</p>
      ${tags ? `<div class="tags">${tags}</div>` : ""}
      ${best.flaw ? `<p class="flaw"><b>알고 사세요:</b> ${best.flaw}</p>` : ""}
      <a class="go ${best.link ? "" : "disabled"}" href="${best.link || "#"}" target="_blank" rel="sponsored noopener">
        ${best.link ? "쿠팡에서 가격 보기" : "링크 준비 중"}
      </a>
    </div>
    ${alts ? `<details class="alts"><summary>다른 선택지 ${rest.slice(0, 2).length}개</summary>${alts}</details>` : ""}
  </div>`;
}

/* ---------- 가구 종류별 상품 목록 페이지 ---------- */
let currentCatKey = null;
let catSortMode = "price";

function catCardHTML(p) {
  const tags = [
    p.folding ? '<span class="tag ok">접이식</span>' : "",
    p.easyMove ? '<span class="tag ok">이사 쉬움</span>' : "",
    ...p.tags.map(t => `<span class="tag">${t}</span>`)
  ].join("");
  const thumb = p.image
    ? `<img class="thumb" src="${p.image}" alt="${p.name}">`
    : `<div class="thumb">사진</div>`;
  return `<div class="slot">
    <div class="pick">
      <div class="pick-top">
        ${thumb}
        <div>
          <h4>${p.name}</h4>
          <div class="price">${priceText(p)}</div>
          ${p.price != null ? `<div class="price-note">${priceMetaText(p)}</div>` : ""}
        </div>
      </div>
      <p class="because">${p.why}</p>
      ${tags ? `<div class="tags">${tags}</div>` : ""}
      ${p.flaw ? `<p class="flaw"><b>알고 사세요:</b> ${p.flaw}</p>` : ""}
      <a class="go ${p.link ? "" : "disabled"}" href="${p.link || "#"}" target="_blank" rel="sponsored noopener">
        ${p.link ? "쿠팡에서 가격 보기" : "링크 준비 중"}
      </a>
    </div>
  </div>`;
}

function renderCatPage() {
  const cat = CATEGORIES.find(c => c.key === currentCatKey);
  if (!cat) return;
  $("catTitle").textContent = cat.key;
  $("catSortPrice").classList.toggle("active", catSortMode === "price");
  $("catSortReviews").classList.toggle("active", catSortMode === "reviews");

  const list = PRODUCTS.filter(p => p.category === cat.key);
  if (list.length === 0) {
    $("catList").innerHTML = `<div class="slot pending">
      <div class="pick">
        아직 기준을 통과한 상품이 없어요. 리뷰를 더 확인하는 중이에요.
        <ul class="cat-tips">${(cat.tips || []).map(t => `<li>${t}</li>`).join("")}</ul>
      </div>
    </div>`;
    return;
  }
  const sorted = list.slice().sort((x, y) => {
    if (catSortMode === "reviews") {
      return (y.reviews == null ? -1 : y.reviews) - (x.reviews == null ? -1 : x.reviews);
    }
    return (x.price == null ? Infinity : x.price) - (y.price == null ? Infinity : y.price);
  });
  $("catList").innerHTML = sorted.map(catCardHTML).join("");
}

function showCatPage(key) {
  closeMenu();
  currentCatKey = key;
  catSortMode = "price";
  renderCatPage();
  form.style.display = "none";
  $("result").classList.remove("show");
  document.body.classList.remove("has-result");
  $("catPage").hidden = false;
  window.scrollTo(0, 0);
}
function hideCatPage() {
  $("catPage").hidden = true;
  if (!document.body.classList.contains("has-result")) form.style.display = "block";
}

document.querySelectorAll(".cat-item[data-cat]").forEach(btn => {
  btn.addEventListener("click", () => showCatPage(btn.dataset.cat));
});
$("catSortPrice").addEventListener("click", () => { catSortMode = "price"; renderCatPage(); });
$("catSortReviews").addEventListener("click", () => { catSortMode = "reviews"; renderCatPage(); });

function render(a) {
  const total = BUDGET_AMOUNT[a.budget];

  // 1. 머리말
  $("heroTitle").textContent =
    `${LABELS.size[a.size]} 방에서 ${LABELS.use[a.use].split("·")[0]} 위주로 지낼 당신을 위한 세트`;
  $("chips").innerHTML =
    QUESTIONS.map(q => `<span class="chip">${LABELS[q][a[q]]}</span>`).join("") +
    `<button type="button" class="chip-edit" id="chipEdit">답 바꾸기</button>`;
  $("chipEdit").addEventListener("click", showQuiz);

  // 2. 핵심 숫자
  const first = CATEGORIES.filter(c => isFirstDay(c, a));
  const later = CATEGORIES.filter(c => !isFirstDay(c, a));
  const bed = bedSize(a);
  const totalWon = total * 10000;
  const firstReal = realTotal(first, a, total);
  const laterReal = realTotal(later, a, total);
  const won = n => n.toLocaleString("ko-KR") + "원";

  $("stats").innerHTML = `
    <div class="stat"><div class="label">추천 매트리스</div><div class="value">${bed.value}</div><div class="sub">${bed.sub}</div></div>
    <div class="stat"><div class="label">총예산 (예시)</div><div class="value">${total}만 원</div><div class="sub">${LABELS.budget[a.budget]}</div></div>
    <div class="stat"><div class="label">첫날 살 것</div><div class="value">${first.length}개</div><div class="sub">${won(firstReal.sum)}${firstReal.hasUnknown ? " (일부 조사중)" : ""}</div></div>`;

  // 2-1. 첫날 필요한 것 합계 vs 예산 (맨 위에 크게)
  const totalOver = firstReal.sum > totalWon;
  $("budgetTotal").innerHTML = `
    <div class="budget-total-row">첫날 필요한 것 합계 <b>${won(firstReal.sum)}</b> / 예산 ${won(totalWon)}</div>
    ${totalOver ? `<div class="budget-total-warn">예산보다 ${won(firstReal.sum - totalWon)} 넘어요</div>` : ""}
    ${firstReal.hasUnknown ? `<div class="budget-total-note">가격을 아직 모르는 항목은 더하지 않았어요.</div>` : ""}`;

  // 3. 세트
  $("firstSum").textContent = won(firstReal.sum) + (firstReal.hasUnknown ? " · 일부 조사중" : "");
  $("laterSum").textContent = won(laterReal.sum) + (laterReal.hasUnknown ? " · 일부 조사중" : "");
  $("firstSlots").innerHTML = first.map(c => slotHTML(c, a, total)).join("");
  $("laterSlots").innerHTML = later.map(c => slotHTML(c, a, total)).join("");
}

/* ---------- 화면 전환 ---------- */
function showResult(a) {
  hideCatPage();
  render(a);
  form.style.display = "none";
  $("result").classList.add("show");
  document.body.classList.add("has-result");
  // 주소에 답 저장 (파일로 열었을 때 막는 브라우저가 있어서 실패해도 넘어가요)
  try {
    const qs = QUESTIONS.map(q => q + "=" + encodeURIComponent(a[q])).join("&");
    history.replaceState(null, "", "?" + qs);
  } catch (err) { /* 무시 */ }
  window.scrollTo(0, 0);
}

function showQuiz() {
  hideCatPage();
  $("result").classList.remove("show");
  document.body.classList.remove("has-result");
  form.style.display = "block";
  quizStep = 0;
  renderQuizStep();
  $("find").scrollIntoView();
}

/* 고른 답 읽기 */
function currentAnswers() {
  const a = {};
  QUESTIONS.forEach(q => {
    const checked = form.querySelector('input[name="' + q + '"]:checked');
    if (checked) a[q] = checked.value;
  });
  return a;
}

/* 고른 보기 색칠 + 버튼 상태 */
function refreshForm() {
  form.querySelectorAll(".options label").forEach(label => {
    const input = label.querySelector("input");
    label.classList.toggle("selected", input.checked);
  });
  const a = currentAnswers();
  $("sizeHint").hidden = a.size !== "unknown";
  const left = QUESTIONS.filter(q => !a[q]).length;
  $("submitBtn").classList.toggle("waiting", left > 0);
  if (left === 0) $("formMsg").textContent = "";
  QUESTIONS.forEach(q => {
    if (a[q]) form.querySelector('input[name="' + q + '"]').closest(".question").classList.remove("missing");
  });
}

form.addEventListener("change", refreshForm);
form.addEventListener("click", () => setTimeout(refreshForm, 0));

/* ---------- 휴대폰: 질문 하나씩 넘기기 ---------- */
const stepMQ = window.matchMedia("(max-width: 640px)");
const stepQuestions = Array.from(form.querySelectorAll(".question"));
let quizStep = 0;

function renderQuizStep() {
  if (!stepMQ.matches) {
    stepQuestions.forEach(q => q.style.display = "");
    $("stepNav").hidden = true;
    $("submitBtn").style.display = "";
    return;
  }
  stepQuestions.forEach((q, i) => q.style.display = i === quizStep ? "" : "none");
  $("stepNav").hidden = false;
  $("stepCount").textContent = (quizStep + 1) + " / " + stepQuestions.length;
  $("stepPrev").disabled = quizStep === 0;
  const isLast = quizStep === stepQuestions.length - 1;
  $("stepNext").style.display = isLast ? "none" : "";
  $("submitBtn").style.display = isLast ? "" : "none";
}
$("stepPrev").addEventListener("click", () => {
  quizStep = Math.max(0, quizStep - 1);
  renderQuizStep();
});
$("stepNext").addEventListener("click", () => {
  const q = stepQuestions[quizStep];
  if (!q.querySelector("input:checked")) {
    q.classList.add("missing");
    return;
  }
  q.classList.remove("missing");
  quizStep = Math.min(stepQuestions.length - 1, quizStep + 1);
  renderQuizStep();
});
if (stepMQ.addEventListener) stepMQ.addEventListener("change", renderQuizStep);
else if (stepMQ.addListener) stepMQ.addListener(renderQuizStep);

/* 양식 제출은 미리보기 창 등에서 막힐 수 있어서 버튼 클릭으로 직접 처리해요 */
form.addEventListener("submit", e => e.preventDefault());
$("submitBtn").addEventListener("click", () => {
  const a = currentAnswers();
  const missing = QUESTIONS.filter(q => !a[q]);
  if (missing.length > 0) {
    // 안 고른 질문 표시하고 거기로 이동
    missing.forEach(q => form.querySelector('input[name="' + q + '"]').closest(".question").classList.add("missing"));
    $("formMsg").textContent = "아직 안 고른 질문이 " + missing.length + "개 있어요.";
    form.querySelector('input[name="' + missing[0] + '"]').closest(".question").scrollIntoView({ block: "center" });
    return;
  }
  track("survey-complete", "설문 완료");
  showResult(a);
});

$("editBtn").addEventListener("click", showQuiz);

/* 쿠팡 버튼(메인 "쿠팡에서 가격 보기" / 대안 "보기") 클릭 수 세기 */
document.addEventListener("click", e => {
  const el = e.target.closest(".go, .alt a");
  if (el && !el.classList.contains("disabled")) track("coupang-click", "쿠팡 버튼 클릭");
});

/* ---------- 공유 ---------- */
$("shareBtn").addEventListener("click", async () => {
  const url = location.href;
  const text = "갖구가에서 만든 내 첫 자취방 가구 계획서예요.";
  try {
    if (navigator.share) {
      await navigator.share({ title: "갖구가 구매 계획서", text, url });
      return;
    }
    await navigator.clipboard.writeText(url);
    $("toast").textContent = "링크를 복사했어요. 카톡에 붙여 넣으세요.";
  } catch (err) {
    $("toast").textContent = "복사가 안 되면 주소창의 링크를 직접 복사해 주세요.";
  }
});

/* ---------- 홈 화면: 배너 넘기기 ---------- */
let slideIdx = 0;
const slides = document.querySelectorAll(".slide");
function goSlide(n) {
  slides[slideIdx].classList.remove("on");
  slideIdx = (n + slides.length) % slides.length;
  slides[slideIdx].classList.add("on");
  $("slideNum").textContent = (slideIdx + 1) + " / " + slides.length;
}
$("prevSlide").addEventListener("click", () => goSlide(slideIdx - 1));
$("nextSlide").addEventListener("click", () => goSlide(slideIdx + 1));
setInterval(() => { if (!document.body.classList.contains("has-result")) goSlide(slideIdx + 1); }, 6000);

/* ---------- 메뉴, 버튼 이동 ---------- */
function goTo(where) {
  closeMenu();
  hideCatPage();
  if (where === "home") { showQuiz(); window.scrollTo(0, 0); return; }
  if (document.body.classList.contains("has-result") && where !== "how") showQuiz();
  const target = where === "how" ? $("how") : $(where);
  if (where === "how") target.open = true;
  target.scrollIntoView({ behavior: "smooth", block: "start" });
}
document.querySelectorAll("[data-go]").forEach(el => {
  el.addEventListener("click", () => goTo(el.dataset.go));
});

/* ---------- 휴대폰: 상단 메뉴 햄버거 ---------- */
function closeMenu() {
  $("menu").classList.remove("open");
  $("menuToggle").setAttribute("aria-expanded", "false");
}
$("menuToggle").addEventListener("click", () => {
  const open = $("menu").classList.toggle("open");
  $("menuToggle").setAttribute("aria-expanded", open ? "true" : "false");
});

/* 상황별 세트 → 바로 결과 */
document.querySelectorAll(".set-card").forEach(card => {
  card.addEventListener("click", () => {
    const a = {};
    card.dataset.preset.split("&").forEach(pair => { const kv = pair.split("="); a[kv[0]] = kv[1]; });
    track("set-" + card.dataset.scene, "세트카드 클릭: " + card.dataset.scene);
    QUESTIONS.forEach(q => {
      const input = form.querySelector('input[name="' + q + '"][value="' + a[q] + '"]');
      if (input) input.checked = true;
    });
    refreshForm();
    showResult(a);
  });
});

/* ---------- 링크로 들어왔을 때: 답이 주소에 있으면 바로 결과 ---------- */
(function initFromURL() {
  const params = new URLSearchParams(location.search);
  const a = {};
  for (const q of QUESTIONS) {
    const v = params.get(q);
    if (!v || !(v in LABELS[q])) return;
    a[q] = v;
    const input = form.querySelector(`input[name="${q}"][value="${v}"]`);
    if (input) input.checked = true;
  }
  refreshForm();
  showResult(a);
})();
refreshForm();
renderQuizStep();
