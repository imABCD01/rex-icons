var WidgetMetadata = {
  id: "tea.popular.people",
  title: "热门人物·48小时轮换",
  version: "1.0.1",
  requiredVersion: "0.0.6",
  description: "每48小时按统一周期轮换TMDB热门人物，三页循环，每页20人；支持人物详情与展开页，与Tea预热系统同页。",
  author: "Tea",
  site: "https://github.com/imABCD01/rex-icons",
  globalParams: [
    { name: "language", title: "语言", type: "language", value: "zh-CN" }
  ],
  modules: [
    {
      id: "popularPeople",
      title: "热门人物·48小时轮换",
      type: "video",
      functionName: "popularPeople",
      cacheDuration: 172800,
      params: [
        { name: "type", title: "类型", type: "constant", value: "popularPeople" }
      ]
    }
  ]
};

var POPULAR_PEOPLE_ROTATION_SECONDS = 172800;
var POPULAR_PEOPLE_PAGE_COUNT = 3;

function popularPeopleRotationInfo(nowMs) {
  const now = Number.isFinite(nowMs) ? nowMs : Date.now();
  const period = Math.floor(now / (POPULAR_PEOPLE_ROTATION_SECONDS * 1000));
  return {
    period: period,
    page: (period % POPULAR_PEOPLE_PAGE_COUNT) + 1,
    pages: POPULAR_PEOPLE_PAGE_COUNT,
    seconds: POPULAR_PEOPLE_ROTATION_SECONDS
  };
}

async function popularPeople(params) {
  const rotation = popularPeopleRotationInfo();
  const language = typeof params?.language === "string" && params.language.trim()
    ? params.language.trim()
    : "zh-CN";
  const response = await Widget.tmdb.get("person/popular", {
    params: { language: language, page: rotation.page }
  });
  if (!response || !Array.isArray(response.results)) {
    throw new Error("热门人物接口返回格式错误");
  }
  if (!response.results.length) {
    throw new Error(`当前48小时人物页（第${rotation.page}页）没有数据`);
  }

  return response.results.slice(0, 20).map(function(person) {
    const knownTitles = (person.known_for || [])
      .map(function(work) { return work.title || work.name || ""; })
      .filter(function(title) { return !!title; })
      .slice(0, 2);
    return {
      id: person.id,
      mediaType: "person",
      title: person.name,
      name: person.name,
      subtitle: knownTitles.join(" / "),
      description: knownTitles.length ? `代表作：${knownTitles.join(" / ")}` : "TMDB热门人物",
      posterPath: person.profile_path || "",
      profilePath: person.profile_path || "",
      backdropPath: ""
    };
  });
}
