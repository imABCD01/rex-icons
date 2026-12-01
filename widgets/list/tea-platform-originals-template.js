WidgetMetadata = {
  id: "tea.makka.platform.originals.template",
  title: "流媒体·独家原创Pro·剧集角标版",
  author: "𝙈𝙖𝙠𝙠𝙖𝙋𝙖𝙠𝙠𝙖",
  description: "各平台独播剧，支持右上角快捷切换出品平台。",
  version: "1.1.2", // 追更详情有界并发、6 小时缓存与基础项降级
  requiredVersion: "0.0.1",
  site: "https://t.me/MakkaPakkaOvO",
  modules: [
    {
      title: "独家原创 & 追更日历",
      functionName: "loadPlatformOriginals",
      type: "video", // 可随意改为 list 横版
      cacheDuration: 3600,
      params: [
        // 1. 平台选择 (已修改为右上角触发)
        {
          name: "sort_by", // 👈 核心修改：将 network 改为 sort_by 触发右上角菜单
          title: "出品平台",
          type: "enumeration",
          value: "213",
          enumOptions: [
            { title: "Netflix (网飞)", value: "213" },
            { title: "HBO (Max)", value: "49" },
            { title: "Apple TV+", value: "2552" },
            { title: "Disney+", value: "2739" },
            { title: "Amazon Prime", value: "1024" },
            { title: "Hulu", value: "453" },
            { title: "Peacock", value: "3353" },
            { title: "Paramount+", value: "4330" },
            { title: "腾讯视频", value: "2007" },
            { title: "爱奇艺", value: "1330" },
            { title: "Bilibili (B站)", value: "1605" },
            { title: "优酷视频", value: "1419" },
            { title: "芒果TV", value: "1631" },
            { title: "TVING (韩)", value: "4096" }
          ],
        },
        // 2. 内容类型
        {
          name: "contentType",
          title: "内容类型",
          type: "enumeration",
          value: "tv",
          enumOptions: [
            { title: "📺 剧集 (默认)", value: "tv" },
            { title: "🎬 电影", value: "movie" },
            { title: "🌸 动漫/动画", value: "anime" },
            { title: "🎤 综艺/真人秀", value: "variety" }
          ]
        },
        // 3. 排序与功能
        {
          name: "sortBy", // 这里保持 camelCase，不会与上面的 sort_by 冲突
          title: "排序与功能",
          type: "enumeration",
          value: "popularity.desc",
          enumOptions: [
            { title: "🔥 综合热度", value: "popularity.desc" },
            { title: "⭐ 最高评分", value: "vote_average.desc" },
            { title: "🆕 最新首播", value: "first_air_date.desc" },
            { title: "📅 按更新时间 (追更模式)", value: "next_episode" },
            { title: "📆 今日播出 (每日榜单)", value: "daily_airing" }
          ],
        },
        // 4. 页码
        {
          name: "page",
          title: "页码",
          type: "page"
        }
      ],
    },
  ],
};

// ==========================================
// 题材映射表
// ==========================================
const GENRE_MAP = {
    10759: "动作冒险", 16: "动画", 35: "喜剧", 80: "犯罪", 99: "纪录片",
    18: "剧情", 10751: "家庭", 10762: "儿童", 9648: "悬疑", 10763: "新闻",
    10764: "真人秀", 10765: "科幻", 10766: "肥皂剧", 10767: "脱口秀",
    10768: "政治", 37: "西部", 28: "动作", 12: "冒险", 14: "奇幻", 
    878: "科幻", 27: "恐怖", 10749: "爱情", 53: "惊悚", 10752: "战争"
};

// ==========================================
// 工具函数
// ==========================================

function formatShortDate(dateStr) {
    if (!dateStr) return "";
    const date = new Date(dateStr);
    const m = (date.getMonth() + 1).toString().padStart(2, '0');
    const d = date.getDate().toString().padStart(2, '0');
    return `${m}-${d}`;
}

function getGenreName(ids) {
    if (!ids || ids.length === 0) return "";
    return GENRE_MAP[ids[0]] || "";
}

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

async function fetchTvDetail(id) {
  const key = `platform_originals_tv_${id}`;
  try {
    const cached = Widget.storage.get(key);
    if (cached && Date.now() - cached.t < 21600000) return cached.data;
  } catch (e) {}
  const data = await Widget.tmdb.get(`/tv/${id}`, { params: { language: "zh-CN" } });
  try { Widget.storage.set(key, { t: Date.now(), data }); } catch (e) {}
  return data;
}

// ==========================================
// 主逻辑
// ==========================================

async function loadPlatformOriginalsTeaBase(params) {
  // 👈 逻辑接管：从 sort_by 获取出品平台 ID
  const networkId = params.sort_by || "213";
  const contentType = params.contentType || "tv";
  const sortBy = params.sortBy || "popularity.desc";
  const page = params.page || 1;

  let endpoint = "/discover/tv";
  let queryParams = {
      with_networks: networkId,
      language: "zh-CN",
      include_null_first_air_dates: false,
      page: page
  };

  if (contentType === "movie") {
    endpoint = "/discover/movie";
    if (sortBy === "first_air_date.desc") queryParams.sort_by = "release_date.desc";
    else if (sortBy === "next_episode" || sortBy === "daily_airing") queryParams.sort_by = "popularity.desc"; 
    else queryParams.sort_by = sortBy;
  } else {
    // TV 类型
    if (contentType === "anime") queryParams.with_genres = "16"; 
    else if (contentType === "variety") queryParams.with_genres = "10764|10767"; 

    // 排序预处理
    if (sortBy === "daily_airing") {
        const today = new Date().toISOString().split("T")[0]; 
        queryParams["air_date.gte"] = today;
        queryParams["air_date.lte"] = today;
        queryParams.sort_by = "popularity.desc";
    } else if (sortBy === "next_episode") {
        queryParams.sort_by = "popularity.desc";
    } else {
        if (sortBy.includes("vote_average")) queryParams["vote_count.gte"] = 100;
        queryParams.sort_by = sortBy;
    }
  }

  try {
    const res = await Widget.tmdb.get(endpoint, { params: queryParams });
    const items = res?.results || [];

    if (items.length === 0) {
      return page === 1 ? [{ id: "empty", title: "暂无数据", subTitle: "尝试切换类型或平台", type: "text" }] : [];
    }

    // === 2. 详情获取与格式化 ===
    const isUpdateMode = (sortBy === "next_episode" || sortBy === "daily_airing");
    const needDetails = (contentType !== "movie" && isUpdateMode);
    const processedItems = await mapLimit(items.slice(0, 20), 4, async (item) => {
        let fullDate = item.first_air_date || item.release_date || "";
        let sortDate = fullDate || "1900-01-01";
        const rawYear = fullDate ? fullDate.substring(0, 4) : "未知";

        // 强力兜底类型
        let fallbackGenre = "剧集";
        if (contentType === "movie") fallbackGenre = "电影";
        if (contentType === "anime") fallbackGenre = "动漫";
        if (contentType === "variety") fallbackGenre = "综艺";
        const genre = getGenreName(item.genre_ids) || fallbackGenre;
        
        let displaySubtitle = ""; 
        let finalYear = rawYear;

        // 如果是追更或今日播出，且不是电影，则去查集数
        if (needDetails) {
            try {
                const detail = await fetchTvDetail(item.id);
                if (detail) {
                    const nextEp = detail.next_episode_to_air;
                    const lastEp = detail.last_episode_to_air;
                    let targetEp = nextEp || lastEp;
                    
                    if (targetEp) {
                        sortDate = targetEp.air_date || sortDate; 
                        fullDate = sortDate; 
                        const shortDate = formatShortDate(sortDate);
                        
                        const s = String(targetEp.season_number).padStart(2,'0');
                        const e = String(targetEp.episode_number).padStart(2,'0');
                        
                        // 组装格式: 02-23 S01-E03 动漫
                        displaySubtitle = `${shortDate} S${s}-E${e} ${genre}`;
                    }
                }
            } catch(e) {}
        }

        // 核心排版逻辑
        if (isUpdateMode) {
            // 【追更/今日播出 模式】
            if (!displaySubtitle) {
                if (contentType === "movie") {
                    displaySubtitle = `${fullDate} ${genre}`; // 如: 2025-07-11 电影
                } else {
                    displaySubtitle = `${formatShortDate(fullDate)} 首播 ${genre}`; 
                }
            }
            // 🚨 关键：将年份强制设为空，防止 Forward 自动把年份加在前面！
            finalYear = ""; 
        } else {
            // 【常规榜单 模式】(综合热度等)
            // 🚨 关键：只传类型，保留年份，Forward 会自动拼成: 年份 • 类型 (如 2026 • 科幻)
            displaySubtitle = genre; 
            finalYear = rawYear; 
        }

        return {
            ...item,
            _fullDate: fullDate,
            _year: finalYear,          // 给内核用的无重复年份
            _genre: genre,
            _sortDate: sortDate,
            _displaySubtitle: displaySubtitle // 给副标题用的文字
        };
    });

    // === 3. 严谨的本地排序 ===
    let finalItems = processedItems;
    
    if (sortBy === "next_episode" && contentType !== "movie") {
        const today = new Date().toISOString().split("T")[0];

        finalItems.sort((a, b) => {
            const dateA = a._sortDate;
            const dateB = b._sortDate;

            const isAFuture = dateA >= today;
            const isBFuture = dateB >= today;

            if (isAFuture && !isBFuture) return -1; 
            if (!isAFuture && isBFuture) return 1;

            if (isAFuture && isBFuture) {
                if (dateA === dateB) return 0;
                return dateA > dateB ? 1 : -1;
            }

            if (dateA === dateB) return 0;
            return dateB > dateA ? 1 : -1; 
        });
    }

    return finalItems.map(item => buildCard(item, contentType));

  } catch (e) {
    return [{ id: "error", title: "请求失败", subTitle: e.message, type: "text" }];
  }
}

function buildCard(item, contentType) {
    const isMovie = contentType === "movie";
    const scoreNum = item.vote_average ? item.vote_average.toFixed(1) : "0.0";
    
    return {
        id: String(item.id),
        tmdbId: parseInt(item.id),
        type: "tmdb",
        mediaType: isMovie ? "movie" : "tv",
        title: item.name || item.title || item.original_name,
        
        // 赋予副标题
        genreTitle: item._displaySubtitle, 
        subTitle: item._displaySubtitle,
        
        description: `${item._displaySubtitle} · ⭐ ${scoreNum}\n${item.overview || "暂无简介"}`,
        
        posterPath: item.poster_path ? `https://image.tmdb.org/t/p/w500${item.poster_path}` : "",
        backdropPath: item.backdrop_path ? `https://image.tmdb.org/t/p/w780${item.backdrop_path}` : "",
        
        // ✨ 底层年份字段，这里已做严格区分处理
        rating: parseFloat(scoreNum) || 0,
        year: item._year || "",
        releaseDate: item._fullDate || ""
    };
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
async function loadPlatformOriginals(params) {
    return enrichTvEpisodeBadges(await loadPlatformOriginalsTeaBase(params || {}));
}
