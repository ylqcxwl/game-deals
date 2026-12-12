#!/usr/bin/env python3
"""抓取 Steam / Epic / Xbox / PlayStation 等平台的真实限免与折扣数据。

数据源（全部公开、无需 API Key）：
  1. Epic Games 官方促销接口 —— 本周免费 / 即将免费
  2. Steam 商店官方 featured 接口 —— 当前特惠（人民币）
  3. GamerPower —— 跨平台限免（Steam / Epic / PS4 / PS5 / Xbox / GOG 等）
  4. CheapShark —— PC 平台折扣比价（Steam / Epic / GOG 等）

输出：data/deals.json
"""

import json
import os
import re
import ssl
import sys
import time
from datetime import datetime, timezone
from urllib.request import Request, urlopen

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUTPUT = os.path.join(ROOT, "data", "deals.json")

UA = "Mozilla/5.0 (compatible; GameDealRadar/1.0; +https://github.com/ylqcxwl/game-deals)"
CTX = ssl._create_unverified_context()

EPIC_URL = (
    "https://store-site-backend-static-ipv4.ak.epicgames.com/freeGamesPromotions"
    "?locale=zh-CN&country=CN&allowCountries=CN"
)
STEAM_URL = "https://store.steampowered.com/api/featuredcategories?cc=cn&l=schinese"
GAMERPOWER_URL = "https://www.gamerpower.com/api/giveaways?type=game"
CHEAPSHARK_URL = (
    "https://www.cheapshark.com/api/1.0/deals"
    "?onSale=1&pageSize=60&sortBy=Savings&upperPrice=50"
)
GETCHEAPGAMES_DEALS_URL = "https://getcheapgames.com/api/deals?limit=100"
GETCHEAPGAMES_GIVEAWAYS_URL = "https://getcheapgames.com/api/giveaways"
GETCHEAPGAMES_BASE = "https://getcheapgames.com"

CHEAPSHARK_STORES = {
    "1": "Steam", "7": "GOG", "8": "EA", "11": "Humble", "25": "Epic",
    "13": "Fanatical", "15": "GamersGate", "16": "GamesPlanet",
    "10": "GreenManGaming", "24": "Nuuvem", "28": "WinGameStore",
    "30": "IndieGala", "31": "GameBillet", "33": "Voidu", "34": "2Game",
    "35": "Gamivo", "36": "Instant-Gaming", "37": "Eneba", "38": "Kinguin",
}


# 游戏类型关键词映射：用于从简介/标题推断类型（中英文）
GENRE_RULES = [
    (("rpg", "role-play", "角色扮演", "日式角色", "jrpg"), "角色扮演"),
    (("射击", "fps", "shooter", "枪战"), "射击"),
    (("解谜", "puzzle", "谜题"), "解谜"),
    (("策略", "strategy", "战术"), "策略"),
    (("模拟", "simulation", "simulat", "经营", "建造"), "模拟经营"),
    (("恐怖", "horror", "惊悚"), "恐怖"),
    (("冒险", "adventure"), "冒险"),
    (("动作", "action", "砍杀"), "动作"),
    (("竞速", "racing", "赛车"), "竞速"),
    (("沙盒", "sandbox", "开放世界"), "沙盒"),
    (("格斗", "fighting", "fight"), "格斗"),
    (("平台", "platformer", "跳跃"), "平台跳跃"),
    (("生存", "survival"), "生存"),
    (("休闲", "casual", "益智"), "休闲"),
    (("独立", "indie"), "独立"),
    (("多人", "multiplayer", "co-op", "联机"), "多人"),
    (("卡丁", "kart"), "竞速"),
    (("科幻", "sci-fi", "cyberpunk", "赛博朋克"), "科幻"),
    (("回合", "turn-based"), "回合制"),
    (("视觉小说", "visual novel"), "视觉小说"),
]


def infer_genres(text, extra=None):
    """从不规范文本中推断游戏类型，最多返回 4 个中文标签。"""
    result = []
    source = (text or "").lower()
    for keywords, label in GENRE_RULES:
        if any(k in source for k in keywords):
            if label not in result:
                result.append(label)
            if len(result) >= 4:
                break
    for label in extra or []:
        mapped = label
        low = str(label).lower()
        for keywords, zh in GENRE_RULES:
            if low in keywords or any(k == low for k in keywords):
                mapped = zh
                break
        if mapped not in result:
            result.append(mapped)
        if len(result) >= 4:
            break
    return result[:4]


def normalize_date(value):
    """把各种日期格式规范成 ISO 8601；无效值返回 None。"""
    if not value:
        return None
    text = str(value).strip()
    if text.lower() in ("n/a", "na", "null", "none", "tbd", "-"):
        return None
    # 兼容 "2026-12-11 23:59:00" 这类无时区字符串，按 UTC 处理
    try:
        dt = datetime.fromisoformat(text.replace("Z", "+00:00"))
        if dt.tzinfo is None:
            dt = dt.replace(tzinfo=timezone.utc)
        return dt.isoformat()
    except ValueError:
        return None


def fetch_json(url, retries=2):
    last = None
    for attempt in range(retries + 1):
        try:
            req = Request(url, headers={"User-Agent": UA, "Accept": "application/json"})
            with urlopen(req, timeout=40, context=CTX) as resp:
                return json.loads(resp.read().decode("utf-8", "replace"))
        except Exception as exc:  # noqa: BLE001 - 单源失败不能拖垮整站
            last = exc
            if attempt < retries:
                time.sleep(2 * (attempt + 1))
    raise last


def iso_from_unix(value):
    try:
        return datetime.fromtimestamp(int(value), tz=timezone.utc).isoformat()
    except (TypeError, ValueError, OSError):
        return None


def parse_epic(raw):
    """Epic 官方：本周免费 + 即将免费。"""
    out = []
    elements = (raw.get("data") or {}).get("Catalog", {}).get("searchStore", {}).get("elements") or []
    now = datetime.now(timezone.utc)

    def best_image(item):
        urls = []
        for img in item.get("keyImages") or []:
            u = img.get("url") or ""
            if u.startswith("http") and "video" not in u:
                urls.append((img.get("type") or "", u))
        for preferred in ("Featured", "Thumbnail", "DieselStoreFrontWide"):
            for t, u in urls:
                if preferred.lower() in t.lower():
                    return u
        return urls[0][1] if urls else None

    for item in elements:
        title = item.get("title") or ""
        if not title:
            continue
        promos = item.get("promotions") or {}
        current = promos.get("promotionalOffers") or []
        upcoming = promos.get("upcomingPromotionalOffers") or []
        price = item.get("price", {}).get("totalPrice", {})
        original = (price.get("originalPrice") or 0) / 100.0
        slug = item.get("productSlug") or item.get("urlSlug")
        url = f"https://store.epicgames.com/zh-CN/p/{slug}" if slug else "https://store.epicgames.com/zh-CN/free-games"
        image = best_image(item)
        base = {
            "id": f"epic-{item.get('id') or slug or title}",
            "title": title,
            "platform": "Epic",
            "platforms": ["Epic"],
            "image": image,
            "url": url,
            "currency": price.get("currencyCode") or "CNY",
            "original_price": original,
            "source": "Epic 官方",
            "description": (item.get("description") or "")[:300],
            "genres": infer_genres((item.get("description") or "") + " " + title),
        }

        placed = False
        for group in current:
            for offer in group.get("promotionalOffers") or []:
                setting = offer.get("discountSetting") or {}
                if setting.get("discountPercentage") not in (0, None):
                    continue
                end = offer.get("endDate")
                start = offer.get("startDate")
                try:
                    end_dt = datetime.fromisoformat(end.replace("Z", "+00:00")) if end else None
                    start_dt = datetime.fromisoformat(start.replace("Z", "+00:00")) if start else None
                except ValueError:
                    continue
                if end_dt and end_dt < now:
                    continue
                out.append({**base, "kind": "free", "price": 0.0, "discount": 100,
                            "start_at": normalize_date(start), "end_at": normalize_date(end)})
                placed = True
                break
            if placed:
                break

        if not placed:
            for group in upcoming:
                for offer in group.get("promotionalOffers") or []:
                    start = offer.get("startDate")
                    out.append({**base, "kind": "upcoming", "price": 0.0, "discount": 100,
                                "start_at": normalize_date(start), "end_at": normalize_date(offer.get("endDate"))})
                    placed = True
                    break
                if placed:
                    break

        if not placed and price.get("discountPrice") == 0 and original > 0:
            out.append({**base, "kind": "free", "price": 0.0, "discount": 100,
                        "start_at": None, "end_at": None})
    return out


def parse_steam(raw):
    """Steam 官方特惠，价格单位为分。"""
    out = []
    items = (raw.get("specials") or {}).get("items") or []
    for item in items:
        if not item.get("discounted"):
            continue
        appid = item.get("id")
        original = (item.get("original_price") or 0) / 100.0
        final = (item.get("final_price") or 0) / 100.0
        if original <= 0 or final >= original:
            continue
        discount = int(round((1 - final / original) * 100))
        image = item.get("large_capsule_image") or item.get("header_image") or item.get("small_capsule_image")
        out.append({
            "id": f"steam-{appid}",
            "title": item.get("name") or "",
            "platform": "Steam",
            "platforms": ["Steam"],
            "kind": "deal",
            "image": image,
            "url": f"https://store.steampowered.com/app/{appid}/",
            "price": round(final, 2),
            "original_price": round(original, 2),
            "discount": discount,
            "currency": item.get("currency") or "CNY",
            "end_at": iso_from_unix(item.get("discount_expiration")),
            "start_at": None,
            "source": "Steam 官方",
            "description": (item.get("body") or "")[:300],
            "genres": infer_genres(item.get("name") or ""),
        })
    return out


def platform_from_gamerpower(text):
    text = (text or "").lower()
    result = []
    if "epic" in text:
        result.append("Epic")
    if "steam" in text:
        result.append("Steam")
    if "ps4" in text or "ps5" in text or "playstation" in text:
        result.append("PlayStation")
    if "xbox" in text:
        result.append("Xbox")
    if "gog" in text:
        result.append("GOG")
    if "switch" in text:
        result.append("Switch")
    if "android" in text or "ios" in text or "mobile" in text:
        result.append("移动端")
    if not result:
        result = ["PC"]
    return result


def parse_gamerpower(raw):
    """GamerPower：跨平台限时免费领取。"""
    out = []
    for item in raw if isinstance(raw, list) else []:
        if (item.get("type") or "").lower() != "game":
            continue
        platforms = platform_from_gamerpower(item.get("platforms"))
        worth_match = re.search(r"[\d.]+", str(item.get("worth") or ""))
        worth = float(worth_match.group()) if worth_match else 0.0
        title = re.sub(r"\s*\((?:Steam|Epic Games|GOG|Xbox.*?|PlayStation.*?)\)\s*Giveaway\s*$", "", item.get("title") or "", flags=re.I)
        title = re.sub(r"\s*Giveaway\s*$", "", title, flags=re.I).strip()
        out.append({
            "id": f"gp-{item.get('id')}",
            "title": title or item.get("title") or "",
            "platform": platforms[0],
            "platforms": platforms,
            "kind": "free",
            "image": item.get("thumbnail") or item.get("image"),
            "url": item.get("open_giveaway_url") or item.get("gamerpower_url"),
            "price": 0.0,
            "original_price": worth,
            "discount": 100 if worth > 0 else None,
            "currency": "USD",
            "end_at": normalize_date(item.get("end_date")),
            "start_at": normalize_date(item.get("published_date")),
            "source": "GamerPower",
            "description": (item.get("description") or "")[:300],
            "genres": infer_genres((item.get("description") or "") + " " + title),
        })
    return out


def parse_cheapshark(raw):
    """CheapShark：PC 平台折扣。按其条款，跳转链接使用 CheapShark redirect。"""
    out = []
    for item in raw if isinstance(raw, list) else []:
        try:
            sale = float(item.get("salePrice") or 0)
            normal = float(item.get("normalPrice") or 0)
        except ValueError:
            continue
        if normal <= 0 or sale >= normal:
            continue
        store = CHEAPSHARK_STORES.get(str(item.get("storeID")), "PC")
        discount = int(round((1 - sale / normal) * 100))
        deal_id = item.get("dealID") or ""
        out.append({
            "id": f"cs-{item.get('gameID')}-{item.get('storeID')}",
            "title": item.get("title") or "",
            "platform": store,
            "platforms": [store],
            "kind": "deal",
            "image": item.get("thumb"),
            "url": f"https://www.cheapshark.com/redirect?dealID={deal_id}",
            "price": round(sale, 2),
            "original_price": round(normal, 2),
            "discount": discount,
            "currency": "USD",
            "end_at": None,
            "start_at": None,
            "source": "CheapShark",
            "description": "",
            "genres": infer_genres(item.get("title") or ""),
        })
    return out


def normalize_platform(platform):
    p = (platform or "").lower()
    if "xbox" in p or "microsoft" in p:
        return "Xbox"
    if p.startswith("ps") or "playstation" in p:
        return "PlayStation"
    if "switch" in p:
        return "Switch"
    if "steam" in p:
        return "Steam"
    if "epic" in p:
        return "Epic"
    if "gog" in p:
        return "GOG"
    if "pc" in p or "ea app" in p or "ubisoft" in p or "rockstar" in p or "bethesda" in p:
        return "PC"
    return "PC"


def parse_getcheapgames_deals(raw):
    """getcheapgames：按平台拆分 offer，覆盖 Xbox / PS4 / PS5 / Switch 等主机平台。"""
    out = []
    games = raw if isinstance(raw, list) else []
    for game in games:
        offers = game.get("offers") or []
        # 每个平台取折扣力度最大的在售 offer
        best = {}
        for offer in offers:
            if not offer.get("inStock"):
                continue
            platform = normalize_platform(offer.get("platform"))
            total = offer.get("totalCents")
            listed = offer.get("listPriceCents")
            if total is None:
                continue
            price = total / 100.0
            original = listed / 100.0 if listed else 0.0
            if original <= 0 and price <= 0:
                continue
            if original > 0 and price >= original:
                continue
            if not original:
                # 部分商店不返回挂牌价，回退到同币种其他商店的挂牌价中位数
                listed_prices = [
                    o.get("listPriceCents") / 100.0
                    for o in offers
                    if o.get("listPriceCents") and o.get("currency") == offer.get("currency")
                ]
                if listed_prices:
                    listed_prices.sort()
                    reference = listed_prices[len(listed_prices) // 2]
                    if reference > price:
                        original = reference
            key = platform
            if key not in best or price < best[key]["price"]:
                best[key] = {
                    "platform": platform,
                    "price": price,
                    "original": original,
                    "currency": offer.get("currency") or "EUR",
                    "store": (offer.get("store") or {}).get("name") or "",
                }
        for platform, offer in best.items():
            original = offer["original"]
            price = offer["price"]
            discount = int(round((1 - price / original) * 100)) if original > 0 else None
            cover = game.get("coverBase") or ""
            image = GETCHEAPGAMES_BASE + cover if cover.startswith("/") else cover
            out.append({
                "id": f"gcg-{game.get('slug')}-{platform}",
                "title": game.get("title") or "",
                "platform": platform,
                "platforms": [platform],
                "kind": "deal",
                "image": image,
                "url": f"{GETCHEAPGAMES_BASE}/game/{game.get('slug')}",
                "price": round(price, 2),
                "original_price": round(original, 2),
                "discount": discount,
                "currency": offer["currency"],
                "end_at": None,
                "start_at": None,
                "source": f"getcheapgames · {offer['store']}",
                "description": "",
                "genres": infer_genres(game.get("title") or "", game.get("genres") or []),
                "genre_raw": (game.get("genres") or [])[:6],
            })
    return out


def parse_getcheapgames_giveaways(raw):
    """getcheapgames：永久免费 / 免费领取 / 免费游玩。"""
    out = []
    items = (raw or {}).get("items") or []
    for game in items:
        platforms = set()
        free_to_keep = bool(game.get("freeToKeep"))
        for offer in game.get("offers") or []:
            if offer.get("totalCents") == 0 and offer.get("inStock"):
                platforms.add(normalize_platform(offer.get("platform")))
        if not platforms:
            continue
        cover = game.get("coverBase") or ""
        image = GETCHEAPGAMES_BASE + cover if cover.startswith("/") else cover
        out.append({
            "id": f"gcg-giveaway-{game.get('slug')}",
            "title": game.get("title") or "",
            "platform": sorted(platforms)[0],
            "platforms": sorted(platforms),
            "kind": "free" if free_to_keep else "f2p",
            "image": image,
            "url": f"{GETCHEAPGAMES_BASE}/game/{game.get('slug')}",
            "price": 0.0,
            "original_price": None,
            "discount": 100 if free_to_keep else None,
            "currency": "",
            "end_at": None,
            "start_at": None,
            "source": "getcheapgames",
            "description": "",
            "genres": infer_genres(game.get("title") or "", game.get("genres") or []),
            "genre_raw": (game.get("genres") or [])[:6],
        })
    return out


def collect():
    sources, items = [], []
    # 读取上一轮结果：某数据源临时失败时沿用其旧条目，避免整站数据出现缺口
    prev = []
    if os.path.exists(OUTPUT):
        try:
            with open(OUTPUT, encoding="utf-8") as fh:
                prev = json.load(fh).get("items", [])
        except (ValueError, OSError):
            prev = []
    jobs = [
        ("Epic 官方", EPIC_URL, parse_epic),
        ("Steam 官方", STEAM_URL, parse_steam),
        ("GamerPower", GAMERPOWER_URL, parse_gamerpower),
        ("CheapShark", CHEAPSHARK_URL, parse_cheapshark),
        ("getcheapgames 折扣", GETCHEAPGAMES_DEALS_URL, parse_getcheapgames_deals),
        ("getcheapgames 限免", GETCHEAPGAMES_GIVEAWAYS_URL, parse_getcheapgames_giveaways),
    ]
    for name, url, parser in jobs:
        try:
            parsed = parser(fetch_json(url))
            items.extend(parsed)
            sources.append({"name": name, "status": "ok", "count": len(parsed)})
            print(f"[OK] {name}: {len(parsed)}")
        except Exception as exc:  # noqa: BLE001
            cached = [p for p in prev
                      if p.get("source") == name or (p.get("source") or "").startswith(name + " ")]
            if cached:
                items.extend(cached)
                sources.append({"name": name, "status": "cached", "count": len(cached), "error": str(exc)[:120]})
                print(f"[CACHED] {name}: 沿用 {len(cached)} 条旧数据", file=sys.stderr)
            else:
                sources.append({"name": name, "status": "error", "count": 0, "error": str(exc)[:200]})
                print(f"[FAIL] {name}: {exc}", file=sys.stderr)

    def richness(item):
        return (
            (1 if item.get("description") else 0)
            + (1 if item.get("genres") else 0)
            + (1 if item.get("end_at") else 0)
            + (1 if item.get("image") else 0)
        )

    # 按标题 + 平台去重，保留信息更完整的一条（融合非空字段，不丢简介/时间）
    def merge_keep_best(old, new):
        best = old if richness(old) >= richness(new) else new
        other = new if best is old else old
        for field in ("description", "genres", "end_at", "start_at", "image", "original_price"):
            if not best.get(field) and other.get(field):
                best[field] = other[field]
        return best

    seen, unique = {}, []
    for item in items:
        key = (re.sub(r"\W+", "", item["title"]).lower(), tuple(sorted(set(item["platforms"]))))
        if key in seen:
            old = seen[key]
            merged = merge_keep_best(old, item)
            unique[unique.index(old)] = merged
            seen[key] = merged
            continue
        seen[key] = item
        unique.append(item)

    # 跨源补全：同名游戏用其他来源的简介与类型补齐空字段
    by_title = {}
    for item in unique:
        norm = re.sub(r"\W+", "", item["title"]).lower()
        if norm:
            by_title.setdefault(norm, []).append(item)
    for norm, group in by_title.items():
        desc = next((i["description"] for i in group if i.get("description")), None)
        genres = next((i["genres"] for i in group if i.get("genres")), None)
        end_at = next((i["end_at"] for i in group if i.get("end_at")), None)
        start_at = next((i["start_at"] for i in group if i.get("start_at")), None)
        for item in group:
            if not item.get("description") and desc:
                item["description"] = desc
            if not item.get("genres") and genres:
                item["genres"] = genres
            if not item.get("end_at") and end_at:
                item["end_at"] = end_at
            if not item.get("start_at") and start_at:
                item["start_at"] = start_at
            if not item.get("description"):
                raw = item.get("genre_raw") or []
                if raw:
                    item["description"] = "类型：" + "、".join(raw)

    # 丢弃已过期的限免（部分数据源会残留），避免一键领取打开失效页面
    now = datetime.now(timezone.utc)
    before = len(unique)
    unique = [item for item in unique if not (
        item["kind"] == "free" and item.get("end_at") and normalize_date(item["end_at"])
        and datetime.fromisoformat(normalize_date(item["end_at"])) < now
    )]
    if before - len(unique):
        print(f"[CLEAN] 移除 {before - len(unique)} 条已过期限免")

    order = {"free": 0, "upcoming": 1, "f2p": 2, "deal": 3}
    unique.sort(key=lambda x: (order.get(x["kind"], 9), -(x.get("discount") or 0), x["title"]))

    payload = {
        "updated_at": datetime.now(timezone.utc).isoformat(),
        "item_count": len(unique),
        "sources": sources,
        "items": unique,
    }
    os.makedirs(os.path.dirname(OUTPUT), exist_ok=True)
    with open(OUTPUT, "w", encoding="utf-8") as fh:
        json.dump(payload, fh, ensure_ascii=False, indent=2)
    print(f"[DONE] {len(unique)} items -> {OUTPUT}")
    if not unique:
        sys.exit(2)


if __name__ == "__main__":
    collect()
