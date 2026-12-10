WidgetMetadata = {
    id: "variety_hub_ultimate_v4_fix",
    title: "全球综艺追更热度榜",
    author: "𝙈𝙖𝙠𝙠𝙖𝙋𝙖𝙠𝙠𝙖",
    description: "综艺更新时间表，热度榜",
    version: "2.0.6", // 热榜免详情 N+1；日历有界并发与基础项降级
    requiredVersion: "0.0.1",
    site: "https://t.me/MakkaPakkaOvO",

    modules: [
        {
            title: "综艺聚合",
            functionName: "loadVarietyUltimate",
            type: "list", // 此处横竖版切换测试均可兼容
            cacheDuration: 1800, // 热榜与日历折中 30 分钟，避免 5 分钟频繁回源
            params: [
                {
                    name: "listType",
                    title: "榜单类型",
                    type: "enumeration",
                    value: "calendar",
                    enumOptions: [
                        { title: "📅 追新榜 (未来排期)", value: "calendar" },
                        { title: "🔥 热度榜 (按流行度)", value: "hot" }
                    ]
                },
                {
                    name: "days",
                    title: "预告范围",
                    type: "enumeration",
                    value: "14",
                    belongTo: { paramName: "listType", value: ["calendar"] },
                    enumOptions: [
                        { title: "未来 7 天", value: "7" },
                        { title: "未来 14 天", value: "14" },
                        { title: "未来 30 天", value: "30" }
                    ]
                },
                {
                    name: "region",
                    title: "地区筛选",
                    type: "enumeration",
                    value: "all",
                    enumOptions: [
                        { title: "🌏 全部地区", value: "all" },
                        { title: "🇨🇳 国内综艺", value: "cn" },
                        { title: "✈️ 国外综艺", value: "global" }
                    ]
                },
                { name: "page", title: "页码", type: "page" }
            ]
        }
    ]
};

// =========================================================================
// 0. 工具函数
// =========================================================================

// 辅助函数：将个位数补零，例如 1 -> 01
// 有界并发：避免一页 20 个详情请求同时打满上游。
async function mapLimit(items, limit, fn) {
    const ret = new Array(items.length);
    let index = 0;
    async function worker() {
        while (index < items.length) {
            const current = index++;
            ret[current] = await fn(items[current], current);
        }
    }
    await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
    return ret;
}

function padZero(num) {
    return String(num).padStart(2, '0');
}

async function varietyTvDetail(id) {
    const key = `variety_tmdb_tv_zh-CN_${getTodayStr()}_${id}`;
    try {
        const cached = Widget.storage.get(key);
        // 与原有日历30分钟刷新保持一致，不套用其他模块TTL。
        if (cached && Date.now() - cached.t < 1800000) return cached.data;
    } catch (_) {}
    const data = await Widget.tmdb.get(`/tv/${id}`, { params: { language: "zh-CN" } });
    if (data && data.id) try {
        Widget.storage.set(key, { t: Date.now(), data });
        const index = (Widget.storage.get("variety_detail_v1_index") || []).filter(k => k !== key);
        index.push(key);
        while (index.length > 80) Widget.storage.remove(index.shift());
        Widget.storage.set("variety_detail_v1_index", index);
    } catch (_) {}
    return data;
}

// 获取今天 (YYYY-MM-DD) - 用于比较
function getTodayStr() {
    const d = new Date();
    const offset = d.getTimezoneOffset() * 60000;
    const local = new Date(d.getTime() - offset);
    return local.toISOString().split('T')[0];
}

// 获取 N 天后的日期
function getFutureDateStr(days) {
    const d = new Date();
    d.setDate(d.getDate() + parseInt(days));
    const offset = d.getTimezoneOffset() * 60000;
    const local = new Date(d.getTime() - offset);
    return local.toISOString().split('T')[0];
}

// =========================================================================
// 1. 核心逻辑
// =========================================================================

async function loadVarietyUltimate(params = {}) {
    const { listType = "calendar", region = "all", days = "14" } = params;
    const page = Math.max(1, parseInt(params.page, 10) || 1);

    const todayStr = getTodayStr();
    const endDate = getFutureDateStr(days);

    let discoverUrl = `/discover/tv`;
    let queryParams = {
        language: "zh-CN",
        page: page,
        with_genres: "10764|10767", 
        sort_by: "popularity.desc",
        "vote_count.gte": 0,
        include_null_first_air_dates: false
    };

    if (region === "cn") {
        queryParams.with_origin_country = "CN";
    } else if (region === "global") {
        queryParams.with_origin_country = "US|KR|JP|GB|TW|HK|TH";
    }

    // === 📅 步骤1：初步筛选 ===
    if (listType === "calendar") {
        // API 查询时，gte 设为今天
        queryParams["air_date.gte"] = todayStr;
        queryParams["air_date.lte"] = endDate;
    }

    const cacheKey = JSON.stringify(["tmdb", discoverUrl, queryParams]);
    let cache = {};
    try { cache = Widget.storage.get("variety_discover_v1") || {}; } catch (_) {}
    try {
        let res;
        try {
            res = await Widget.tmdb.get(discoverUrl, { params: queryParams });
            if (res && Array.isArray(res.results) && res.results.length) {
                cache[cacheKey] = { t: Date.now(), data: res };
                Object.keys(cache).sort((a,b) => cache[b].t - cache[a].t).slice(24).forEach(k => { delete cache[k]; });
                try { Widget.storage.set("variety_discover_v1", cache); } catch (_) {}
            }
        } catch (e) {
            if (!cache[cacheKey] || Date.now() - cache[cacheKey].t >= 1800000) throw e;
            res = cache[cacheKey].data;
        }
        const rawResults = res.results || [];

        if (rawResults.length === 0) return [];

        const detailedItems = (await mapLimit(rawResults, 4, async (item) => {
            if (!item.poster_path) return null;

            // 普通热榜所需字段 discover 已完整提供，不再额外请求 20 次详情。
            if (listType === "hot") {
                return { detail: item, sortDate: item.first_air_date || "", epString: "" };
            }

            try {
                const detail = await varietyTvDetail(item.id);
                const nextEp = detail.next_episode_to_air;
                const lastEp = detail.last_episode_to_air;
                let sortDate = "1900-01-01";
                let epString = "";

                // last 可能是今天而 next 已指向下周；先取窗口内最近一集。
                const episode = [nextEp, lastEp].filter(ep => ep && ep.air_date >= todayStr && ep.air_date <= endDate)
                    .sort((a, b) => a.air_date.localeCompare(b.air_date))[0];
                if (episode) {
                    sortDate = episode.air_date;
                    epString = `S${padZero(episode.season_number)}-E${padZero(episode.episode_number)}`;
                } else {
                    sortDate = item.first_air_date || "";
                    epString = "首播";
                }
                if (!sortDate || sortDate < todayStr || sortDate > endDate) return null;
                return { detail, sortDate, epString };
            } catch (e) {
                // 单部详情失败时使用 discover 基础信息，不再无声丢掉整项。
                return { detail: item, sortDate: "", epString: "排期待确认" };
            }
        })).filter(Boolean);

        // === 📅 步骤3：排序 (今天 -> 未来) ===
        if (listType === "calendar") {
            detailedItems.sort((a, b) => {
                if (!a.sortDate) return b.sortDate ? 1 : 0;
                if (!b.sortDate) return -1;
                if (a.sortDate === b.sortDate) return 0;
                return a.sortDate > b.sortDate ? 1 : -1; 
            });
        }

        return detailedItems.map(data => {
            const { detail, epString, sortDate } = data;
            
            const ratingNum = detail.vote_average ? detail.vote_average.toFixed(1) : "0.0";
            const ratingText = ratingNum > 0 ? `${ratingNum}分` : "暂无评分";
            
            let finalSubTitle = "";

            if (listType === "calendar") {
                // 生成副标题：8.5分 • S01-E03
                finalSubTitle = `${ratingText} • ${epString}`;  
            } else {
                // 热度榜副标题
                finalSubTitle = `${ratingText} • 热度 ${Math.round(detail.popularity)}`;
            }

            // 提取年份，用当前播出的这集的年份
            const yearStr = sortDate ? sortDate.substring(0, 4) : (detail.first_air_date || "").substring(0, 4);

            return {
                id: String(detail.id),
                tmdbId: detail.id,
                type: "tmdb",
                mediaType: "tv",
                title: detail.name || detail.original_name,
                
                // 给横版的副标题
                genreTitle: finalSubTitle, 
                subTitle: finalSubTitle,
                
                posterPath: detail.poster_path ? `https://image.tmdb.org/t/p/w500${detail.poster_path}` : "",
                backdropPath: detail.backdrop_path ? `https://image.tmdb.org/t/p/w780${detail.backdrop_path}` : "",
                description: `📅 播出时间: ${sortDate || "排期待确认"}\n${detail.overview || "暂无简介"}`,
                rating: parseFloat(ratingNum),
                
                // 核心字段回归
                year: yearStr,           // 负责横版榜单前面拼接的年份："2026"
                releaseDate: sortDate    // 负责竖版海报下方显示的完整日期："2026-02-23"
            };
        });

    } catch (e) {
        return [{ id: "err", type: "text", title: "加载失败", subTitle: e.message }];
    }
}
