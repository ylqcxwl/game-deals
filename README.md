# 游戏限免 · 折扣雷达

聚合 Steam、Epic Games、Xbox、PlayStation、Nintendo Switch 等平台的游戏限免与折扣信息。**所有条目均为公开接口抓取的真实数据**，不含任何虚构内容。

在线访问：<https://ylqcxwl.github.io/game-deals/>

## 数据来源

| 数据源 | 内容 | 接口 |
| --- | --- | --- |
| Epic Games 官方 | 本周免费 / 即将免费、中国区价格 | `store-site-backend-static-ipv4.ak.epicgames.com/freeGamesPromotions` |
| Steam 官方 | 当前特惠、中国区人民币价格、折扣结束时间 | `store.steampowered.com/api/featuredcategories?cc=cn&l=schinese` |
| GamerPower | 跨平台限时免费领取 | `gamerpower.com/api/giveaways` |
| CheapShark | PC 平台折扣比价 | `cheapshark.com/api/1.0/deals` |
| getcheapgames | Xbox / PS4 / PS5 / Switch 折扣与免费游戏 | `getcheapgames.com/api/deals`、`/api/giveaways` |

## 工作方式

- `scripts/fetch_data.py` 抓取上述接口，统一字段后写入 `data/deals.json`
- GitHub Actions 每 6 小时运行一次（也可在 Actions 页面手动触发），有变化则自动提交
- 前端为纯静态页面，直接读取 `data/deals.json`，可部署到任意静态托管

## 本地运行

```bash
python scripts/fetch_data.py      # 刷新数据
python -m http.server 8000        # 启动本地预览
# 浏览器打开 http://localhost:8000
```

## 一键领取

思路借鉴 [vogler/free-games-claimer](https://github.com/vogler/free-games-claimer) 的「遍历免费游戏列表 → 逐个领取 → 本地 JSON 记录状态 → 结果反馈」，改成静态站能做到的形态：

- **全部打开领取页**：一个按钮批量打开当前所有待领限免的官方/活动领取页，复用浏览器已登录的商店会话，本站不接触任何账号信息
- **领取清单**：侧滑面板按「待领取 / 已领取 / 已结束」列出全部限免，支持单个领取、标记已领、撤销、复制全部链接、重置标记
- **本地状态**：领取记录存 `localStorage`（`game-deal-radar-claims-v1`），按游戏 id 记状态与时间，刷新不丢
- **过期保护**：抓取脚本过滤已过期的限免；前端对过期条目禁用领取按钮
- **弹窗拦截提示**：浏览器拦截多标签打开时会提示允许弹出窗口或改用清单逐个点击

> 边界：GitHub Pages 是纯静态站，无法代替登录和下单。真正无人值守的自动领取需要 Playwright + 本地浏览器 profile（即 free-games-claimer 的做法），本站只负责把领取入口一次性摆到你面前。

## 说明

- Epic / Steam 的价格为**中国区人民币**，其他平台为接口返回的原始币种（多为美元或欧元）
- 「限免领取」指限时免费、领取后永久入库；「免费游玩」指常驻免费游戏（F2P）
- 卡片展示游戏类型、简介、限免时间范围，并对有结束时间的限免显示每秒刷新的倒计时
- 时间按浏览器所在时区显示；Steam/Epic 为中国区人民币，其他平台为接口原始币种
- 价格、库存与领取资格以各商店页面为准，本页仅供参考
