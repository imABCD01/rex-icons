WidgetMetadata = {
    id: "tea.imdb_cn_fix_.template",
    title: "IMDb热榜·剧集角标版",
    author: "𝙈𝙖𝙠𝙠𝙖𝙋𝙖𝙠𝙠𝙖",
    description: "IMDb全球榜单，支持日/周维度切换。",
    version: "1.0.7", // 图片域名迁移；电影/剧集双源允许单源降级
    requiredVersion: "0.0.1",
    site: "https://t.me/MakkaPakkaOvO",
    globalParams: [],
    modules: [
        {
            title: "🔥 影视榜单",
            functionName: "loadImdbList",
            type: "video", // 升级为 video 排版模式，保持 UI 统一
            cacheDuration: 3600,
            params: [
                {
                    name: "sort_by", // 👈 魔法字段：把 category 改为 sort_by 触发右上角菜单
                    title: "榜单类型",
                    type: "enumeration",
                    value: "trending_week",
                    enumOptions: [
                        { title: "📅 本周热榜 (Trending Week)", value: "trending_week" },
                        { title: "🔥 今日热榜 (Trending Day)", value: "trending_day" },
                        { title: "🌊 流行趋势 (Popular)", value: "popular" },
                        { title: "💎 高分神作 (Top Rated)", value: "top_rated" },
                        { title: "🇨🇳 国产剧热度 (模拟云合)", value: "china_tv" },
                        { title: "🇨🇳 国产电影热度 (模拟)", value: "china_movie" }
                    ]
                },
                {
                    name: "mediaType",
                    title: "范围 (仅全球榜有效)",
                    type: "enumeration",
                    value: "all",
                    // 👇 联动依赖名同步修改为 sort_by
                    belongTo: { paramName: "sort_by", value: ["trending_week", "trending_day", "popular", "top_rated"] },
                    enumOptions: [
                        { title: "全部 (剧集+电影)", value: "all" },
                        { title: "电影", value: "movie" },
                        { title: "剧集", value: "tv" }
                    ]
                },
                { name: "page", title: "页码", type: "page" }
            ]
        }
    ]
};

// ================= 逻辑部分 =================

const GENRE_MAP = {
    28: "动作", 12: "冒险", 16: "动画", 35: "喜剧", 80: "犯罪", 99: "纪录片",
    18: "剧情", 10751: "家庭", 14: "奇幻", 36: "历史", 27: "恐怖", 10402: "音乐",
    9648: "悬疑", 10749: "爱情", 878: "科幻", 10770: "电视电影", 53: "惊悚",
    10752: "战争", 37: "西部", 10759: "动作冒险", 10762: "儿童", 10763: "新闻",
    10764: "真人秀", 10765: "科幻奇幻", 10766: "肥皂剧", 10767: "脱口秀", 10768: "战争政治"
};

function getGenreText(ids) {
    if (!ids || !Array.isArray(ids)) return "";
    return ids.map(id => GENRE_MAP[id]).filter(Boolean).slice(0, 3).join(" / ");
}

function buildItem(item, forceType) {
    if (!item) return null;
    const type = forceType || item.media_type || (item.title ? "movie" : "tv");
    const title = item.title || item.name;
    const fullDate = item.release_date || item.first_air_date || ""; // 提取完整日期
    const year = fullDate.substring(0, 4);
    const score = item.vote_average ? item.vote_average.toFixed(1) : "0.0";
    const genre = getGenreText(item.genre_ids);

    return {
        id: String(item.id),
        tmdbId: parseInt(item.id),
        type: "tmdb",
        mediaType: type,
        title: title,
        
        // 横竖版适配：将完整日期拼接到副标题或简介位置
        subTitle: fullDate ? `⭐ ${score} | ${fullDate}` : `⭐ ${score}`,
        description: fullDate ? `${fullDate} · ⭐ ${score}\n${item.overview || "暂无简介"}` : item.overview,
        
        // 传递给内核，提取横版年份
        releaseDate: fullDate,
        
        posterPath: item.poster_path ? `https://shrill-poetry-07fc.2407813427.workers.dev/t/p/w500${item.poster_path}` : "",
        backdropPath: item.backdrop_path ? `https://shrill-poetry-07fc.2407813427.workers.dev/t/p/w780${item.backdrop_path}` : "",
        rating: parseFloat(score) || 0,
        year: year,
        genreTitle: genre || (type === "tv" ? "剧集" : "电影") // 优化横版类型显示
    };
}

async function loadImdbListTeaBase(params) {
    // 👈 逻辑接管：从 sort_by 获取分类，如果没有则默认取 trending_week
    const category = params.sort_by || "trending_week";
    const mediaType = params.mediaType || "all";
    const page = params.page || 1;

    try {
        let items = [];

        // --- 1. 国产热度 (模拟) ---
        if (category.startsWith("china_")) {
            const isTv = category === "china_tv";
            const endpoint = isTv ? "tv" : "movie";
            const res = await Widget.tmdb.get(`/discover/${endpoint}`, {
                params: {
                    language: "zh-CN",
                    page: page,
                    sort_by: "popularity.desc",
                    with_original_language: "zh",
                    "vote_count.gte": 2 // 稍微放宽限制
                }
            });
            items = (res.results || []).map(i => buildItem(i, endpoint));
            return items;
        }

        // --- 2. 全球榜单 (Trending / Popular / Top Rated) ---
        
        // 2.1 实时热度 (Day / Week)
        if (category.startsWith("trending_")) {
            const timeWindow = category === "trending_day" ? "day" : "week";
            const res = await Widget.tmdb.get(`/trending/${mediaType}/${timeWindow}`, { 
                params: { language: "zh-CN", page: page } 
            });
            items = (res.results || []).map(i => buildItem(i));
        } 
        
        // 2.2 流行 & 高分 (混合处理)
        else {
            if (mediaType === "all") {
                const [resultM, resultT] = await Promise.allSettled([
                    Widget.tmdb.get(`/movie/${category}`, { params: { language: "zh-CN", page: page } }),
                    Widget.tmdb.get(`/tv/${category}`, { params: { language: "zh-CN", page: page } })
                ]);
                const resM = resultM.status === "fulfilled" ? resultM.value : null;
                const resT = resultT.status === "fulfilled" ? resultT.value : null;
                if (!resM && !resT) throw new Error("电影与剧集榜单均请求失败");
                const movies = resM ? (resM.results || []).map(i => buildItem(i, "movie")) : [];
                const tvs = resT ? (resT.results || []).map(i => buildItem(i, "tv")) : [];
                
                // 混合排序
                items = [...movies, ...tvs].sort((a, b) => {
                    if (category === "top_rated") return parseFloat(b.rating) - parseFloat(a.rating);
                    return 0; // Popular 本身没有统一标准值，简单合并
                }).slice(0, 20);
            } else {
                const res = await Widget.tmdb.get(`/${mediaType}/${category}`, { 
                    params: { language: "zh-CN", page: page } 
                });
                items = (res.results || []).map(i => buildItem(i, mediaType));
            }
        }

        return items;

    } catch (e) {
        return [{
            id: "error",
            type: "text",
            title: "加载异常",
            description: "网络波动，请下拉刷新"
        }];
    }
}


// ================= Tea HTML-template TV episode badge v1 =================
// 复刻 makka11 可用链路：type:url + link + durationText，loadDetail 还原原生 TMDB。
var TV_BADGE_MEMORY = {};
var TV_BADGE_PREFIX = "tea_tv_template_badge_v1:";
var TV_BADGE_MAX_ITEMS = 24;
var TV_BADGE_RELAY = "https://rex-mod-cdn.2407813427.workers.dev/relay/tmdb/3/tv/";

function tvBadgeToday() {
    var d = new Date();
    return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
}
function tvBadgeStorageGet(key) {
    try { return Widget.storage && Widget.storage.get ? Widget.storage.get(key) : null; } catch (_) { return null; }
}
function tvBadgeStorageSet(key, value) {
    try { if (Widget.storage && Widget.storage.set) Widget.storage.set(key, value); } catch (_) {}
}
function tvBadgeCacheGet(id) {
    var key = TV_BADGE_PREFIX + id;
    var now = Date.now();
    var mem = TV_BADGE_MEMORY[key];
    if (mem && mem.expires > now) return { hit: true, label: mem.label };
    var saved = tvBadgeStorageGet(key);
    if (saved && saved.expires > now && typeof saved.label === "string") {
        TV_BADGE_MEMORY[key] = saved;
        return { hit: true, label: saved.label };
    }
    return { hit: false };
}
function tvBadgeCacheSet(id, label, ttl) {
    var value = { label: label || "", expires: Date.now() + ttl };
    TV_BADGE_MEMORY[TV_BADGE_PREFIX + id] = value;
    tvBadgeStorageSet(TV_BADGE_PREFIX + id, value);
}
function tvBadgeParseResponse(resp) {
    var data = resp && Object.prototype.hasOwnProperty.call(resp, "data") ? resp.data : resp;
    if (typeof data === "string") { try { data = JSON.parse(data); } catch (_) { return null; } }
    return data && typeof data === "object" && data.id ? data : null;
}
async function tvBadgeFetchDetail(id) {
    // 公共中继对电视剧详情做 6 小时边缘缓存，降低首页多行重复补查的上游压力。
    if (Widget.http && Widget.http.request) {
        try {
            var resp = await Widget.http.request({ url: TV_BADGE_RELAY + id + "?language=zh-CN", method: "GET", timeout: 8000 });
            var cached = tvBadgeParseResponse(resp);
            if (cached) return cached;
        } catch (_) { /* 继续走 Rex 内置 TMDB 通道 */ }
    }
    var fresh = await Widget.tmdb.get("/tv/" + id, { params: { language: "zh-CN" } });
    var parsed = tvBadgeParseResponse(fresh);
    if (!parsed) throw new Error("TV detail unavailable");
    return parsed;
}
function tvBadgeLabel(d) {
    if (!d) return { label: "", ended: false };
    var status = String(d.status || "");
    var ended = status === "Ended" || status === "Canceled";
    var seasons = Array.isArray(d.seasons) ? d.seasons.filter(function (s) { return s && Number(s.season_number) > 0; }) : [];
    var seasonCount = Math.max(Number(d.number_of_seasons) || 0, seasons.length);
    var totalEpisodes = Number(d.number_of_episodes) || 0;
    var today = tvBadgeToday();
    var active = d.last_episode_to_air || null;
    var next = d.next_episode_to_air || null;
    // TMDB 的 next_episode_to_air 可能已经是今天：到播出日即按已更新展示。
    if (next && next.air_date && next.air_date <= today && (!active || !active.air_date || next.air_date >= active.air_date)) active = next;
    var season = active && Number(active.season_number) > 0 ? Number(active.season_number) : 0;
    var episode = active && Number(active.episode_number) > 0 ? Number(active.episode_number) : 0;
    var genres = Array.isArray(d.genres) ? d.genres : [];
    var variety = genres.some(function (g) { return g && (Number(g.id) === 10764 || Number(g.id) === 10767); });
    var unit = variety ? "期" : "集";
    var label = "";
    if (ended) {
        // 自制模板支持“季”；若同时给 makka11 使用，建议它以总集数为主。
        if (seasonCount > 1) label = "全" + seasonCount + "季";
        else if (totalEpisodes > 0) label = "全" + totalEpisodes + unit;
        else if (episode > 0) label = "全" + episode + unit;
    } else {
        if (episode > 0) {
            // 以空格分隔季号，makka11 会转成 S03E08；自制模板则显示 S3·更新至8集。
            label = season > 1 ? "S" + season + " 更新至" + episode + unit : "更新至" + episode + unit;
        } else if (seasonCount > 1) label = "共" + seasonCount + "季";
        else if (totalEpisodes > 0) label = "共" + totalEpisodes + unit;
    }
    return { label: label, ended: ended };
}
async function tvBadgeGetLabel(id) {
    var cached = tvBadgeCacheGet(id);
    if (cached.hit) return cached.label;
    try {
        var detail = await tvBadgeFetchDetail(id);
        var result = tvBadgeLabel(detail);
        tvBadgeCacheSet(id, result.label, result.ended ? 7 * 86400000 : 21600000);
        return result.label;
    } catch (_) {
        tvBadgeCacheSet(id, "", 1800000);
        return "";
    }
}
function tvBadgeId(item) {
    var raw = item && (item.tmdbId || item.id);
    var id = String(raw == null ? "" : raw).replace(/^tv\./, "");
    return /^\d+$/.test(id) && Number(id) > 0 ? id : "";
}
function tvBadgeRawImage(value) {
    if (typeof value !== "string" || !value || value.charAt(0) === "/" || value.indexOf("icon:") === 0) return value;
    var match = value.match(/\/t\/p\/(?:w\d+|original)(\/[^"?#]+)/);
    return match ? match[1] : value;
}
function tvBadgeTemplateItem(item, id, label) {
    var link = "douban-airing:tv:" + id;
    // 参考可用链路：首页模板桥接可能丢弃 durationText，简介首行是已验证的透传兜底。
    // tea-backdrop-episodes 会从首行读取角标，并在剧情简介中过滤这一行，不产生重复文案。
    var description = String(item.description || "");
    var carriedDescription = description.split(/\r?\n/).some(function (line) { return line.trim() === label; })
        ? description : [label, description].filter(Boolean).join("\n");
    var copy = Object.assign({}, item, {
        id: link,
        link: link,
        type: "url",
        mediaType: "tv",
        description: carriedDescription,
        durationText: label
    });
    // 与可用 douban-airing 条目一致，图片保留 TMDB 原始路径，交给 Rex 转 icon:。
    ["posterPath", "backdropPath", "coverUrl", "detailPoster"].forEach(function (key) {
        if (copy[key]) copy[key] = tvBadgeRawImage(copy[key]);
    });
    if (Array.isArray(copy.backdropPaths)) copy.backdropPaths = copy.backdropPaths.map(tvBadgeRawImage);
    return copy;
}
async function enrichTvEpisodeBadges(items) {
    if (!Array.isArray(items) || items.length === 0) return items;
    var targets = [];
    for (var i = 0; i < items.length && targets.length < TV_BADGE_MAX_ITEMS; i++) {
        var item = items[i];
        if (!item || item.type !== "tmdb") continue;
        var mediaType = item.mediaType || item.media_type;
        // 兼容旧版聚合缓存：{ id: "tv.12345", type: "tmdb" } 没有 mediaType。
        if (!mediaType && /^tv\./.test(String(item.id || ""))) mediaType = "tv";
        if (mediaType !== "tv") continue;
        // 已由数据源提供角标时不覆盖，也不产生详情请求。
        if (typeof item.durationText === "string" && /(?:集|期|季)/.test(item.durationText)) continue;
        var id = tvBadgeId(item);
        if (id) targets.push({ index: i, id: id });
    }
    if (!targets.length) return items;
    var output = items.slice();
    var cursor = 0;
    async function worker() {
        while (cursor < targets.length) {
            var current = targets[cursor++];
            var label = await tvBadgeGetLabel(current.id);
            if (label) output[current.index] = tvBadgeTemplateItem(output[current.index], current.id, label);
        }
    }
    var workers = [];
    for (var w = 0; w < Math.min(4, targets.length); w++) workers.push(worker());
    await Promise.all(workers);
    return output;
}

// 与参考模块一致：列表用 url 透传模板字段，打开时还原为 Rex 原生 TMDB 详情。
async function loadDetail(link) {
    var match = /^(?:douban-airing|tmdb):(movie|tv):(\d+)$/.exec(String(link || ""));
    if (!match) return [];
    return { id: match[2], type: "tmdb", mediaType: match[1] };
}

// ---- Tea TV badge wrappers：保留原处理器，统一在出口补充剧集角标 ----
async function loadImdbList(params) {
    return enrichTvEpisodeBadges(await loadImdbListTeaBase(params || {}));
}
