#!/usr/bin/env python3
"""B站榜单外部同步：本机出口拉榜单（CF边缘被412），精确TMDB映射后经CF API合并进通用榜单B站平台表。
只写 chartPlatformUrls.bilibili 与 urls 增量；不动其他平台、游标、lastRefreshed。
用法: python3 bilibili-charts-sync.py [--dry-run]
"""
import json
import os
import plistlib
import re
import sys
import time
import urllib.parse
import urllib.request
from pathlib import Path

ACCOUNT = os.environ['CF_ACCOUNT_ID']
NAMESPACE = 'd8f3b0ae11924582bcc2a3dfa6416b5e'
TOKEN = os.environ['CF_TOKEN']
KV_BASE = f'https://api.cloudflare.com/client/v4/accounts/{ACCOUNT}/storage/kv/namespaces/{NAMESPACE}/values/'
RELAY = os.environ.get('TMDB_RELAY_BASE', 'https://cdn.imabcd.dpdns.org/relay/tmdb/3')
STATE_DIR = Path(os.environ.get('CHARTS_SYNC_STATE_DIR', '/var/minis/shared/rex-charts-sync'))
STATE_DIR.mkdir(parents=True, exist_ok=True)
CACHE_FILE = STATE_DIR / 'bilibili-title-cache.json'
LOG_FILE = STATE_DIR / 'sync-log.jsonl'
DRY = '--dry-run' in sys.argv


def http_json(url, headers=None, timeout=40, retries=3):
    last = None
    for _ in range(retries):
        try:
            req = urllib.request.Request(url, headers={'User-Agent': 'Mozilla/5.0', **(headers or {})})
            with urllib.request.urlopen(req, timeout=timeout) as r:
                return json.loads(r.read().decode('utf-8'))
        except Exception as exc:
            last = exc
            time.sleep(2)
    raise RuntimeError(f'GET failed: {url.split("?")[0]}: {last}')


def tmdb_key():
    if os.environ.get('TMDB_API_KEY'):
        return os.environ['TMDB_API_KEY']
    plist = Path('/var/minis/workspace/rex-backup-20261207/library-credentials.plist')
    if plist.exists():
        d = plistlib.load(open(plist, 'rb'))
        return d['preferences']['tmdb'].decode()
    return ''  # GitHub runner: workers.dev 中继自动注入密钥


def norm(t):
    t = re.sub(r'\s*[【\[(（][^】\])）]*(?:版|语|配音|独播|限免|会员|纯享|加更|精编|4k|hd|抢先|未删减|彩蛋|特辑)[^】\])）]*[】\])）]', '', t, flags=re.I)
    return re.sub(r'[\s·•・:：!！?？,，.。、\'"“”‘’\-—–_~～()（）\[\]【】《》「」『』]', '', t.strip().lower())


def kv(method, key, value=None):
    headers = {'Authorization': f'Bearer {TOKEN}', 'Accept': 'application/json', 'User-Agent': 'Tea-Bilibili-Sync'}
    data = None
    if value is not None:
        data = json.dumps(value, ensure_ascii=False, separators=(',', ':')).encode()
        headers['Content-Type'] = 'text/plain; charset=utf-8'
    last = None
    for _ in range(3):
        try:
            req = urllib.request.Request(KV_BASE + urllib.parse.quote(key, safe=''), data=data, headers=headers, method=method)
            with urllib.request.urlopen(req, timeout=60) as r:
                raw = r.read()
            if method == 'PUT':
                env = json.loads(raw)
                if not env.get('success'):
                    raise RuntimeError(f'KV PUT failed: {env.get("errors")}')
                return True
            return json.loads(raw)
        except Exception as exc:
            last = exc
            time.sleep(2)
    raise RuntimeError(f'KV {method} {key}: {last}')


def main():
    key = tmdb_key()
    cache = {}
    if CACHE_FILE.exists():
        cache = json.loads(CACHE_FILE.read_text())
    rank = http_json('https://api.bilibili.com/pgc/season/rank/web/list?day=7&season_type=3',
                     headers={'Origin': 'https://www.bilibili.com', 'Referer': 'https://www.bilibili.com/'})
    items = (rank.get('data') or {}).get('list') or []
    if rank.get('code') != 0 or not items:
        raise RuntimeError(f'bilibili rank invalid: code={rank.get("code")}')
    items = items[:10]
    urls, matched, searches = [], 0, 0
    for it in items:
        title = str(it.get('title') or '').strip()
        if not title:
            continue
        ck = norm(title)
        entry = cache.get(ck)
        if entry is None:
            searches += 1
            params = {'query': title, 'language': 'zh-CN', 'include_adult': 'false'}
            if key:
                params['api_key'] = key
            q = urllib.parse.urlencode(params)
            res = http_json(f'{RELAY}/search/tv?{q}')
            cands = res.get('results') or []
            exact = [c for c in cands if norm(c.get('name') or '') == ck or norm(c.get('original_name') or '') == ck]
            if not exact:
                stripped = re.sub(r'(第[一二三四五六七八九十\d]+[季部]|[·\s]?(传承季|探案季|续篇|下篇|上篇)|\s*\d+$|[·\s]?\d+)$', '', title).strip()
                if stripped != title:
                    params2 = {'query': stripped, 'language': 'zh-CN', 'include_adult': 'false'}
                    if key:
                        params2['api_key'] = key
                    q2 = urllib.parse.urlencode(params2)
                    res2 = http_json(f'{RELAY}/search/tv?{q2}')
                    searches += 1
                    exact = [c for c in (res2.get('results') or []) if norm(c.get('name') or '') == norm(stripped)]
            if exact:
                c = exact[0]
                entry = {'id': c['id'], 'name': c.get('name'), 'poster': c.get('poster_path'), 'backdrop': c.get('backdrop_path'), 'ts': int(time.time())}
            else:
                entry = {'miss': True, 'ts': int(time.time())}
            cache[ck] = entry
        if entry.get('miss'):
            continue
        matched += 1
        if entry.get('poster'):
            urls.append(f'https://image.tmdb.org/t/p/w500{entry["poster"]}')
        if entry.get('backdrop'):
            urls.append(f'https://image.tmdb.org/t/p/w780{entry["backdrop"]}')
            urls.append(f'https://image.tmdb.org/t/p/w1280{entry["backdrop"]}')
    urls = list(dict.fromkeys(urls))[:30]
    table = kv('GET', 'preheat:module:current_home_actual')
    platforms = table.get('chartPlatformUrls') or {}
    old = platforms.get('bilibili') or []
    platforms['bilibili'] = urls
    merged = list(dict.fromkeys(urls + (table.get('urls') or [])))[:96]
    table['chartPlatformUrls'] = platforms
    table['urls'] = merged
    table['externalPlatformSync'] = {'platform': 'bilibili', 'at': int(time.time() * 1000), 'matched': matched, 'searches': searches}
    result = {'ok': True, 'raw': len(items), 'matched': matched, 'searches': searches,
              'bilibiliUrls': len(urls), 'oldBilibiliUrls': len(old), 'tableUrls': len(merged), 'dryRun': DRY}
    if not DRY:
        kv('PUT', 'preheat:module:current_home_actual', table)
        verified = False
        for attempt in range(4):
            time.sleep(3)
            verify = kv('GET', 'preheat:module:current_home_actual')
            if (verify.get('chartPlatformUrls') or {}).get('bilibili') == urls:
                verified = True
                break
            # Worker 小时刷新可能覆盖本次写入；重读最新表再合并重试一次
            if attempt == 1:
                fresh = verify
                fresh_platforms = fresh.get('chartPlatformUrls') or {}
                fresh_platforms['bilibili'] = urls
                fresh['chartPlatformUrls'] = fresh_platforms
                fresh['urls'] = list(dict.fromkeys(urls + (fresh.get('urls') or [])))[:96]
                fresh['externalPlatformSync'] = table['externalPlatformSync']
                kv('PUT', 'preheat:module:current_home_actual', fresh)
        result['verified'] = verified
        CACHE_FILE.write_text(json.dumps(cache, ensure_ascii=False, indent=2))
    with LOG_FILE.open('a') as f:
        f.write(json.dumps({'t': int(time.time()), **result}, ensure_ascii=False) + '\n')
    print(json.dumps(result, ensure_ascii=False, indent=2))


if __name__ == '__main__':
    main()
