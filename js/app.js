(function () {
  "use strict";

  var state = {
    items: [],
    filtered: [],
    kind: "all",
    platform: "all",
    sort: "default",
    query: "",
    shown: 24
  };

  var KIND_LABEL = {
    free: "限时免费",
    upcoming: "即将免费",
    f2p: "免费游玩",
    deal: "折扣"
  };

  var $ = function (id) { return document.getElementById(id); };

  // 领取状态持久化（思路借鉴 free-games-claimer 的 jsonDb：按游戏 id 记录状态与时间）
  var CLAIM_KEY = "game-deal-radar-claims-v1";
  var claims = {};

  function loadClaims() {
    try {
      claims = JSON.parse(localStorage.getItem(CLAIM_KEY) || "{}") || {};
    } catch (e) {
      claims = {};
    }
  }

  function saveClaims() {
    try { localStorage.setItem(CLAIM_KEY, JSON.stringify(claims)); } catch (e) { /* 隐私模式下忽略 */ }
  }

  function claimable() {
    return state.items.filter(function (item) {
      return item.kind === "free" && item.url;
    });
  }

  function claimStatus(item) {
    if (item.end_at && new Date(item.end_at).getTime() <= Date.now()) return "expired";
    return (claims[item.id] && claims[item.id].status) || "pending";
  }

  function markClaimed(id, title) {
    claims[id] = { title: title, status: "done", time: new Date().toISOString() };
    saveClaims();
  }

  function pendingItems() {
    return claimable().filter(function (item) { return claimStatus(item) === "pending"; });
  }

  function openClaimLink(url) {
    // 不用 noopener 特性，否则返回值恒为 null，无法检测弹窗拦截
    var win = window.open(url, "_blank");
    if (win) {
      try { win.opener = null; } catch (e) { /* 跨域忽略 */ }
      return true;
    }
    return false;
  }

  function openAll() {
    var list = pendingItems();
    if (!list.length) {
      notifyClaim("没有待领取的游戏了，清单已清空 ✓");
      renderDrawer();
      return;
    }
    var opened = 0, blocked = 0;
    list.forEach(function (item) {
      if (openClaimLink(item.url)) {
        opened++;
        markClaimed(item.id, item.title);
      } else {
        blocked++;
      }
    });
    var msg = "已打开 " + opened + " 个领取页，并标记为已领取";
    if (blocked) msg += "；" + blocked + " 个被浏览器拦截，请允许本站弹出窗口或在清单里逐个点击";
    updateClaimBar();
    renderDrawer();
    render();
    notifyClaim(msg);
  }

  var flashTimer;
  function notifyClaim(text) {
    $("drawer-tip").textContent = text;
    $("claim-summary").textContent = text;
    clearTimeout(flashTimer);
    flashTimer = setTimeout(updateClaimBar, 4000);
  }

  function updateClaimBar() {
    var all = claimable();
    var pending = pendingItems().length;
    var done = all.filter(function (i) { return claimStatus(i) === "done"; }).length;
    $("claim-summary").textContent = "当前 " + all.length + " 款可领取 · 待领 " + pending + " 款 · 已领 " + done + " 款";
    $("claim-all").disabled = pending === 0;
    $("drawer-claim-all").disabled = pending === 0;
    $("drawer-sub").textContent = "共 " + all.length + " 款 · 待领 " + pending + " · 已领 " + done;
  }

  function drawerItemHtml(item) {
    var status = claimStatus(item);
    var image = item.image
      ? '<img src="' + escapeHtml(item.image) + '" alt="" loading="lazy" referrerpolicy="no-referrer">'
      : "";
    var platform = (item.platforms || [item.platform])[0] || "";
    var left = item.end_at ? timeLeft(item.end_at) : "";
    var tag = status === "done" ? '<span class="claim-tag done">✓ 已领取</span>'
      : status === "expired" ? '<span class="claim-tag expired">已结束</span>'
      : '<span class="claim-tag pending">待领取</span>';
    var action = status === "pending"
      ? '<a class="claim-open" href="' + escapeHtml(item.url) + '" target="_blank" rel="noopener noreferrer" data-claim-open="' + escapeHtml(item.id) + '">领取 ↗</a>' +
        '<button type="button" class="claim-mark" data-claim-mark="' + escapeHtml(item.id) + '">标记已领</button>'
      : '<button type="button" class="claim-mark" data-claim-undo="' + escapeHtml(item.id) + '">撤销</button>';
    return '<div class="drawer-item' + (status === "done" ? " is-done" : "") + '">' +
      '<div class="drawer-thumb">' + image + '</div>' +
      '<div class="drawer-info">' +
        '<div class="drawer-title">' + escapeHtml(item.title) + '</div>' +
        '<div class="drawer-meta"><span>' + escapeHtml(platform) + '</span>' + tag +
          (left ? '<span>⏳ ' + escapeHtml(left) + '</span>' : '') + '</div>' +
        '<div class="drawer-actions">' + action + '</div>' +
      '</div>' +
    '</div>';
  }

  function renderDrawer() {
    var list = claimable().slice().sort(function (a, b) {
      var sa = claimStatus(a) === "pending" ? 0 : claimStatus(a) === "done" ? 1 : 2;
      var sb = claimStatus(b) === "pending" ? 0 : claimStatus(b) === "done" ? 1 : 2;
      return sa - sb || platformPriority(a.platform) - platformPriority(b.platform);
    });
    $("drawer-list").innerHTML = list.length
      ? list.map(drawerItemHtml).join("")
      : '<p class="drawer-empty">当前没有可领取的限免游戏。</p>';
    updateClaimBar();
  }

  function openDrawer() {
    $("claim-mask").hidden = false;
    $("claim-drawer").hidden = false;
    document.body.style.overflow = "hidden";
    renderDrawer();
  }

  function closeDrawer() {
    $("claim-mask").hidden = true;
    $("claim-drawer").hidden = true;
    document.body.style.overflow = "";
  }

  function bindClaimEvents() {
    $("claim-all").addEventListener("click", openAll);
    $("drawer-claim-all").addEventListener("click", openAll);
    $("claim-open-panel").addEventListener("click", openDrawer);
    $("drawer-close").addEventListener("click", closeDrawer);
    $("claim-mask").addEventListener("click", closeDrawer);
    document.addEventListener("keydown", function (e) {
      if (e.key === "Escape" && !$("claim-drawer").hidden) closeDrawer();
    });

    $("drawer-copy").addEventListener("click", function () {
      var urls = pendingItems().map(function (i) { return i.title + " — " + i.url; }).join("\n");
      if (!urls) { notifyClaim("没有待领取的链接可复制"); return; }
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(urls).then(function () { notifyClaim("已复制 " + pendingItems().length + " 条领取链接"); },
          function () { notifyClaim("复制失败，请在清单里逐个点击"); });
      } else {
        notifyClaim("浏览器不支持剪贴板，请在清单里逐个点击");
      }
    });

    $("drawer-reset").addEventListener("click", function () {
      claims = {};
      saveClaims();
      notifyClaim("已重置全部领取标记");
      renderDrawer();
      render();
    });

    $("drawer-list").addEventListener("click", function (e) {
      var btn = e.target.closest("[data-claim-mark], [data-claim-undo], [data-claim-open]");
      if (!btn) return;
      var id = btn.dataset.claimMark || btn.dataset.claimUndo || btn.dataset.claimOpen;
      var item = claimable().filter(function (i) { return i.id === id; })[0];
      if (!item) return;
      if (btn.dataset.claimUndo) {
        delete claims[id];
        saveClaims();
        renderDrawer();
        render();
      } else {
        markClaimed(id, item.title);
        renderDrawer();
        render();
      }
    });

    // 卡片上的「领取」按钮：打开官方页面并自动标记
    $("grid").addEventListener("click", function (e) {
      var a = e.target.closest("[data-card-claim]");
      if (!a) return;
      var item = claimable().filter(function (i) { return i.id === a.dataset.cardClaim; })[0];
      if (item) { markClaimed(item.id, item.title); updateClaimBar(); }
    });
  }

  function money(value, currency) {
    if (value === null || value === undefined || value === "") return "—";
    var symbol = currency === "CNY" ? "¥" : currency === "USD" ? "$" : currency === "EUR" ? "€" : "";
    return symbol + Number(value).toFixed(2);
  }

  function platformPriority(p) {
    var order = ["Steam", "Epic", "Xbox", "PlayStation", "Switch", "GOG", "PC"];
    var i = order.indexOf(p);
    return i === -1 ? 99 : i;
  }

  function fmtDate(value) {
    if (!value) return "";
    var d = new Date(value);
    if (isNaN(d.getTime())) return "";
    return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" +
      String(d.getDate()).padStart(2, "0") + " " + String(d.getHours()).padStart(2, "0") +
      ":" + String(d.getMinutes()).padStart(2, "0");
  }

  function timeRange(item) {
    if (item.kind === "upcoming") {
      var s = fmtDate(item.start_at);
      return s ? "🗓 " + s + " 起" : "";
    }
    if (!item.end_at) return "";
    var e = fmtDate(item.end_at);
    if (!e) return "";
    var start = fmtDate(item.start_at);
    return start ? "🗓 " + start + " ~ " + e : "🗓 截止 " + e;
  }

  function timeLeft(endAt) {
    if (!endAt) return "";
    var end = new Date(endAt).getTime();
    if (isNaN(end)) return "";
    var diff = end - Date.now();
    if (diff <= 0) return "已结束";
    var days = Math.floor(diff / 86400000);
    var hours = Math.floor((diff % 86400000) / 3600000);
    var mins = Math.floor((diff % 3600000) / 60000);
    var secs = Math.floor((diff % 60000) / 1000);
    if (days > 0) return "剩余 " + days + " 天 " + hours + " 时 " + mins + " 分";
    if (hours > 0) return "剩余 " + hours + " 时 " + mins + " 分 " + secs + " 秒";
    return "剩余 " + mins + " 分 " + secs + " 秒";
  }

  function tickCountdowns() {
    var nodes = document.querySelectorAll("[data-end]");
    for (var i = 0; i < nodes.length; i++) {
      var text = timeLeft(nodes[i].getAttribute("data-end"));
      if (text) nodes[i].textContent = "⏳ " + text;
    }
  }

  function escapeHtml(text) {
    return String(text == null ? "" : text).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }

  function cardHtml(item) {
    var isFree = item.kind === "free" || item.kind === "upcoming" || item.kind === "f2p";
    var badgeClass = ["free", "upcoming", "f2p", "deal"].indexOf(item.kind) >= 0 ? item.kind : "deal";
    var priceClass = item.price === 0 ? "" : " paid";
    var image = item.image
      ? '<img src="' + escapeHtml(item.image) + '" alt="' + escapeHtml(item.title) + '" loading="lazy" referrerpolicy="no-referrer" onerror="this.style.display=\'none\'">'
      : "";
    var platforms = (item.platforms || [item.platform]).slice().sort(function (a, b) {
      return platformPriority(a) - platformPriority(b);
    });
    var platHtml = platforms.map(function (p) {
      return '<span class="plat">' + escapeHtml(p) + "</span>";
    }).join("");
    var discountHtml = item.discount && item.discount > 0
      ? '<span class="badge discount">-' + item.discount + "%</span>" : "";
    var oldPrice = item.original_price && item.original_price > item.price
      ? '<span class="price-old">' + money(item.original_price, item.currency) + "</span>" : "";
    var genreHtml = (item.genres || []).slice(0, 4).map(function (g) {
      return '<span class="genre">' + escapeHtml(g) + "</span>";
    }).join("");
    var desc = item.description || "";
    if (desc.length > 110) desc = desc.slice(0, 110) + "…";
    var descHtml = desc
      ? '<p class="card-desc" title="' + escapeHtml(item.description || "") + '">' + escapeHtml(desc) + "</p>"
      : "";
    var range = timeRange(item);
    var rangeHtml = range ? '<div class="time-range">' + escapeHtml(range) + "</div>" : "";
    var showCountdown = (item.kind === "free" || item.kind === "upcoming") && item.end_at;
    var leftHtml = showCountdown
      ? '<div class="countdown" data-end="' + escapeHtml(item.end_at) + '">⏳ ' + escapeHtml(timeLeft(item.end_at)) + "</div>"
      : "";
    var priceLabel = isFree ? "免费" : money(item.price, item.currency);
    var isClaimable = item.kind === "free" && item.url;
    var claimStatusNow = isClaimable ? claimStatus(item) : "";
    var claimBtn;
    if (claimStatusNow === "expired") {
      claimBtn = '<span class="go-btn is-disabled">已结束</span>';
    } else if (isClaimable) {
      claimBtn = '<a class="go-btn claim-card-btn" data-card-claim="' + escapeHtml(item.id) + '" href="' + escapeHtml(item.url) + '" target="_blank" rel="noopener noreferrer">' +
          (claimStatusNow === "done" ? "✓ 已领取" : "🎁 领取") + '</a>';
    } else {
      claimBtn = '<a class="go-btn" href="' + escapeHtml(item.url) + '" target="_blank" rel="noopener noreferrer">前往</a>';
    }

    return '<article class="card' + (claimStatusNow === "done" ? " is-claimed" : "") + '">' +
      '<div class="card-cover' + (image ? "" : " no-image") + '">' + image +
        '<div class="badges"><span class="badge ' + badgeClass + '">' + (KIND_LABEL[item.kind] || "优惠") + "</span>" + discountHtml + "</div>" +
      "</div>" +
      '<div class="card-body">' +
        '<h3 class="card-title">' + escapeHtml(item.title) + "</h3>" +
        '<div class="card-meta">' + platHtml + genreHtml + "</div>" +
        descHtml +
        '<div class="price-row"><span class="price-now' + priceClass + '">' + priceLabel + "</span>" + oldPrice +
          (item.currency && !isFree ? '<span class="price-currency">' + escapeHtml(item.currency) + "</span>" : "") + "</div>" +
        rangeHtml + leftHtml +
        '<div class="card-foot"><span class="source" title="' + escapeHtml(item.source) + '">' + escapeHtml(item.source) + "</span>" +
        claimBtn + '</div>' +
      "</div>" +
      "</article>";
  }

  function applyFilters() {
    var q = state.query.trim().toLowerCase();
    var list = state.items.filter(function (item) {
      if (state.kind !== "all" && item.kind !== state.kind) return false;
      if (state.platform !== "all" && (item.platforms || []).indexOf(state.platform) === -1) return false;
      if (q) {
        var haystack = (item.title + " " + (item.description || "") + " " + (item.genres || []).join(" ")).toLowerCase();
        if (haystack.indexOf(q) === -1) return false;
      }
      return true;
    });

    if (state.sort === "discount") {
      list.sort(function (a, b) { return (b.discount || 0) - (a.discount || 0); });
    } else if (state.sort === "price") {
      list.sort(function (a, b) { return (a.price || 0) - (b.price || 0); });
    } else if (state.sort === "ending") {
      list.sort(function (a, b) {
        var ae = a.end_at ? new Date(a.end_at).getTime() : Infinity;
        var be = b.end_at ? new Date(b.end_at).getTime() : Infinity;
        return ae - be;
      });
    } else if (state.sort === "title") {
      list.sort(function (a, b) { return a.title.localeCompare(b.title, "zh-CN"); });
    }

    state.filtered = list;
    state.shown = 24;
    render();
  }

  function render() {
    var list = state.filtered;
    var visible = list.slice(0, state.shown);
    $("grid").innerHTML = visible.map(cardHtml).join("");
    $("empty").hidden = list.length > 0;
    $("load-more").hidden = list.length <= state.shown;
    $("result-count").innerHTML = "共找到 <strong>" + list.length + "</strong> 个优惠";
    tickCountdowns();
  }

  function buildPlatforms() {
    var counts = {};
    state.items.forEach(function (item) {
      (item.platforms || [item.platform]).forEach(function (p) {
        counts[p] = (counts[p] || 0) + 1;
      });
    });
    var names = Object.keys(counts).sort(function (a, b) {
      return platformPriority(a) - platformPriority(b) || counts[b] - counts[a];
    });
    var select = $("platform-select");
    var chips = $("platform-chips");
    names.forEach(function (name) {
      var option = document.createElement("option");
      option.value = name;
      option.textContent = name + " (" + counts[name] + ")";
      select.appendChild(option);
      var chip = document.createElement("button");
      chip.type = "button";
      chip.className = "chip";
      chip.textContent = name + " " + counts[name];
      chip.dataset.platform = name;
      chips.appendChild(chip);
    });
  }

  function bindEvents() {
    $("kind-tabs").addEventListener("click", function (e) {
      var btn = e.target.closest(".tab");
      if (!btn) return;
      state.kind = btn.dataset.kind;
      [].forEach.call(document.querySelectorAll(".tab"), function (t) {
        var active = t === btn;
        t.classList.toggle("is-active", active);
        t.setAttribute("aria-selected", active ? "true" : "false");
      });
      applyFilters();
    });

    $("platform-chips").addEventListener("click", function (e) {
      var chip = e.target.closest(".chip");
      if (!chip) return;
      var value = chip.dataset.platform === state.platform ? "all" : chip.dataset.platform;
      state.platform = value;
      $("platform-select").value = value;
      [].forEach.call(document.querySelectorAll(".chip"), function (c) {
        c.classList.toggle("is-active", c.dataset.platform === value);
      });
      applyFilters();
    });

    $("platform-select").addEventListener("change", function (e) {
      state.platform = e.target.value;
      [].forEach.call(document.querySelectorAll(".chip"), function (c) {
        c.classList.toggle("is-active", c.dataset.platform === state.platform);
      });
      applyFilters();
    });

    $("sort-select").addEventListener("change", function (e) {
      state.sort = e.target.value;
      applyFilters();
    });

    var timer;
    $("search").addEventListener("input", function (e) {
      clearTimeout(timer);
      var value = e.target.value;
      timer = setTimeout(function () { state.query = value; applyFilters(); }, 160);
    });

    $("load-more").addEventListener("click", function () {
      state.shown += 24;
      render();
    });

    $("reset-btn").addEventListener("click", function () {
      state.kind = "all";
      state.platform = "all";
      state.query = "";
      state.sort = "default";
      $("search").value = "";
      $("platform-select").value = "all";
      $("sort-select").value = "default";
      [].forEach.call(document.querySelectorAll(".tab"), function (t) {
        t.classList.toggle("is-active", t.dataset.kind === "all");
      });
      [].forEach.call(document.querySelectorAll(".chip"), function (c) { c.classList.remove("is-active"); });
      applyFilters();
    });
  }

  function showStats(data) {
    var counts = { free: 0, deal: 0 };
    var platforms = {};
    data.items.forEach(function (item) {
      if (item.kind === "free" || item.kind === "upcoming" || item.kind === "f2p") counts.free++;
      if (item.kind === "deal") counts.deal++;
      (item.platforms || [item.platform]).forEach(function (p) { platforms[p] = 1; });
    });
    $("stat-free").textContent = counts.free;
    $("stat-deal").textContent = counts.deal;
    $("stat-platform").textContent = Object.keys(platforms).length;

    var updated = new Date(data.updated_at);
    if (!isNaN(updated.getTime())) {
      $("update-time").textContent = "数据更新于 " + updated.toLocaleString("zh-CN", { hour12: false });
    }

    $("source-list").innerHTML = (data.sources || []).map(function (s) {
      var ok = s.status === "ok" || s.status === "cached";
      var note = s.status === "cached" ? " · 沿用缓存" : s.status === "ok" ? "" : " · 暂不可用";
      return '<span class="source-pill"><span class="dot' + (ok ? "" : " error") + '"></span>' +
        escapeHtml(s.name) + " <small>" + s.count + " 条" + note + "</small></span>";
    }).join("");
  }

  function init() {
    setInterval(tickCountdowns, 1000);
    fetch("data/deals.json", { cache: "no-store" })
      .then(function (r) {
        if (!r.ok) throw new Error("HTTP " + r.status);
        return r.json();
      })
      .then(function (data) {
        state.items = data.items || [];
        if (!state.items.length) throw new Error("数据为空");
        // 兜底：任何数据源漏掉 id 时，用标题+平台生成稳定键
        state.items.forEach(function (item, idx) {
          if (!item.id) {
            item.id = "auto-" + (item.title + "|" + (item.platforms || []).join(","))
              .toLowerCase().replace(/[^a-z0-9\u4e00-\u9fa5]+/g, "-").slice(0, 60) + "-" + idx;
          }
        });
        loadClaims();
        buildPlatforms();
        showStats(data);
        bindEvents();
        bindClaimEvents();
        updateClaimBar();
        applyFilters();
      })
      .catch(function (err) {
        $("result-count").textContent = "数据加载失败：" + err.message;
        $("empty").hidden = false;
      });
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();
