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

    return '<article class="card">' +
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
        '<a class="go-btn" href="' + escapeHtml(item.url) + '" target="_blank" rel="noopener noreferrer">前往</a></div>' +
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
      return '<span class="source-pill"><span class="dot' + (s.status === "ok" ? "" : " error") + '"></span>' +
        escapeHtml(s.name) + " <small>" + s.count + " 条" + (s.status === "ok" ? "" : " · 暂不可用") + "</small></span>";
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
        buildPlatforms();
        showStats(data);
        bindEvents();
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
