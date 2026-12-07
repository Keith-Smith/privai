"""
osint_scraper.py — OSINT data collection engine.
Combines targeted query building, DuckDuckGo HTML-lite search, 
GitHub & Reddit API lookups, and returns structured footprint data.
"""
import aiohttp
import asyncio
import re
import random
from bs4 import BeautifulSoup
from ddgs import DDGS

# ---------------------------------------------------------------------------
# ---------------------------------------------------------------------------
# Guardrails & Seed Utilities
# ---------------------------------------------------------------------------

UNSEARCHABLE_CATEGORIES = {"ssn", "social_security", "drivers_license", "password", "pin", "dl", "credit_card"}

def unwrap_seed(data):
    """Unwrap nested seed_data wrappers added by the vault service."""
    while isinstance(data, dict) and 'seed_data' in data and len(data.keys()) == 1:
        data = data['seed_data']
    return data


def extract_seed_fields(seed_data):
    """
    Parse seed_data (which can be a dynamic array of field objects from the UI,
    or a generic dict, or a string) into a structured dictionary of searchable strings.
    Filters out any field flagged as searchable:false or in the blacklist.
    Returns: {"name": str|None, "location": str|None, "searchable_anchors": list[str]}
    """
    seed_data = unwrap_seed(seed_data)
    fields = {"name": None, "location": None, "searchable_anchors": [], "usernames": []}

    def _is_safe(key, value, is_searchable=True):
        if not is_searchable: return False
        if not value or not str(value).strip(): return False
        k = str(key).lower()
        for bad in UNSEARCHABLE_CATEGORIES:
            if bad in k:
                return False
        return True

    # If it's the new UI dynamic array format: [{"key": "Phone", "value": "123", "searchable": true}]
    if isinstance(seed_data, list) and all(isinstance(x, dict) and 'value' in x for x in seed_data):
        for item in seed_data:
            key = item.get("key", "")
            val = str(item.get("value", "")).strip()
            is_searchable = item.get("searchable", True)
            
            if not _is_safe(key, val, is_searchable):
                continue
                
            kl = key.lower()
            if not fields["name"] and ("name" in kl or kl == "full name" or kl == "first name"):
                fields["name"] = val
            elif not fields["location"] and ("location" in kl or "address" in kl or "city" in kl or "state" in kl):
                fields["location"] = val
            elif "username" in kl or "github" in kl or "reddit" in kl or "handle" in kl:
                fields["usernames"].append(val)
            else:
                fields["searchable_anchors"].append(val)
        return fields

    # If it's a generic dict (legacy or custom uploaded JSON)
    if isinstance(seed_data, dict):
        for k, v in seed_data.items():
            if k == "anchors" and isinstance(v, list):
                for a in v:
                    if _is_safe(k, a): fields["searchable_anchors"].append(str(a))
                continue
            
            if isinstance(v, (str, int, float)) and _is_safe(k, v):
                val = str(v).strip()
                kl = str(k).lower()
                if not fields["name"] and ("name" in kl):
                    fields["name"] = val
                elif not fields["location"] and ("location" in kl or "city" in kl or "state" in kl):
                    fields["location"] = val
                elif "username" in kl or "github" in kl or "reddit" in kl or "handle" in kl:
                    fields["usernames"].append(val)
                else:
                    fields["searchable_anchors"].append(val)
        return fields

    # Legacy string format
    if isinstance(seed_data, str):
        lines = [l.strip() for l in seed_data.split('\n') if l.strip()]
        for line in lines:
            if _is_safe("text", line):
                if fields["name"] is None:
                    fields["name"] = line
                elif not fields["location"] and re.search(r'[A-Z]{2}$|county|city|AR|TX|CA|FL|NY', line, re.I):
                    fields["location"] = line
                else:
                    fields["searchable_anchors"].append(line)
                    
    return fields


# ---------------------------------------------------------------------------
# Query Builder — constructs targeted people-search queries
# ---------------------------------------------------------------------------

def build_queries(seed_data) -> list:
    """
    Build 4–8 targeted search queries from identity anchors.
    Ensures that blacklisted or non-searchable fields are NEVER queried.
    """
    f = extract_seed_fields(seed_data)
    name = f["name"]
    location = f["location"]
    anchors = f["searchable_anchors"]
    queries = []

    if not name:
        # Fallback: just use whatever searchable anchors we have
        return [f'"{s}"' for s in anchors[:4] if s]

    # Helper to extract just city/state from a full address string for broader search matches
    def simplify_location(loc_str):
        # Look for State abbreviation (AR, NY, CA) or pull the last 2-3 words
        import re
        state_match = re.search(r'\b([A-Z]{2})\b', loc_str)
        if state_match:
            parts = [p.strip(',') for p in loc_str.split()]
            try:
                state_idx = parts.index(state_match.group(1))
                if state_idx > 0:
                    return f"{parts[state_idx-1]} {parts[state_idx]}"
            except ValueError:
                pass
        return loc_str # fallback to full if we can't parse it easily

    simpler_loc = simplify_location(location) if location else ""

    # Core identity query
    if simpler_loc:
        queries.append(f'"{name}" {simpler_loc}')
        queries.append(f'"{name}" {simpler_loc} phone OR address OR age OR "born"')
    else:
        queries.append(f'"{name}" phone OR address OR age')

    # People-search site specific queries
    if simpler_loc:
        queries.append(f'"{name}" site:whitepages.com {simpler_loc}')
        queries.append(f'"{name}" site:fastpeoplesearch.com {simpler_loc}')
        queries.append(f'"{name}" site:spokeo.com {simpler_loc}')
    else:
        queries.append(f'"{name}" site:whitepages.com')
        queries.append(f'"{name}" site:fastpeoplesearch.com')
        queries.append(f'"{name}" site:spokeo.com')

    # Cross-reference with other safe anchors (emails, usernames, phones, etc.)
    # Exhaustive combinations: name + location + anchor, name + anchor, etc.
    for anchor in anchors:
        safe_anchor = f'"{anchor}"' if ' ' not in str(anchor) else f'{anchor}'
        queries.append(f'"{name}" {safe_anchor}')
        if simpler_loc:
            queries.append(f'"{name}" {simpler_loc} {safe_anchor}')
            queries.append(f'"{name}" site:whitepages.com {safe_anchor}')
            queries.append(f'"{name}" site:spokeo.com {safe_anchor}')

    return list(dict.fromkeys(queries))[:15]  # remove duplicates and cap at 15 queries



# ---------------------------------------------------------------------------
# DuckDuckGo HTML-Lite Search — returns list of result URLs
# ---------------------------------------------------------------------------

DDG_HEADERS = {
    "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:125.0) Gecko/20100101 Firefox/125.0",
    "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
    "Accept-Language": "en-US,en;q=0.5",
    "Referer": "https://html.duckduckgo.com/",
}


async def ddg_search_urls(query: str, session: aiohttp.ClientSession, max_results: int = 5) -> list:
    """
    Query DuckDuckGo HTML-lite endpoint and parse result URLs.
    Uses the /html/ endpoint which doesn't require JS and is more lenient.
    Returns list of result dicts: {title, url, snippet}
    """
    try:
        params = {"q": query, "ia": "web"}
        async with session.get(
            "https://html.duckduckgo.com/html/",
            params=params,
            headers=DDG_HEADERS,
            timeout=aiohttp.ClientTimeout(total=15)
        ) as resp:
            if resp.status != 200:
                return []
            html = await resp.text()

        soup = BeautifulSoup(html, "html.parser")
        results = []
        for result in soup.select(".result")[:max_results]:
            title_el = result.select_one(".result__title a")
            snippet_el = result.select_one(".result__snippet")
            if not title_el:
                continue
            href = title_el.get("href", "")
            # DDG wraps links — extract real URL from uddg param
            url_match = re.search(r'uddg=([^&]+)', href)
            if url_match:
                from urllib.parse import unquote
                href = unquote(url_match.group(1))
            if href.startswith("http"):
                from urllib.parse import urlparse
                parsed = urlparse(href)
                if not parsed.path or parsed.path == '/':
                    continue
                    
                snippet_text = snippet_el.get_text(strip=True) if snippet_el else ""
                snippet_lower = snippet_text.lower()
                if 'find people instantly' in snippet_lower or 'search for someone' in snippet_lower:
                    continue
                    
                import re
                if re.search(r'\b\d{2,}\+? (?:results?|records?|people named|profiles?)\b', snippet_lower):
                    continue
                if re.match(r'^/name/[^/]+/?$', parsed.path):
                    continue
                    
                results.append({
                    "title": title_el.get_text(strip=True),
                    "url": href,
                    "snippet": snippet_text
                })
        return results
    except Exception as e:
        # Fallback: use DDGS library
        try:
            def do_search():
                return list(DDGS().text(query, max_results=max_results))
            raw = await asyncio.to_thread(do_search)
            return [{"title": r.get("title",""), "url": r.get("href",""), "snippet": r.get("body","")} for r in raw if r.get("href","").startswith("http")]
        except Exception:
            return []


async def run_ddg_searches(queries: list) -> list:
    """
    Run multiple DDG queries using the ddgs library and collect unique result URLs.
    Returns list of all {title, url, snippet} across all queries.
    Uses asyncio.to_thread to avoid blocking the event loop.
    """
    all_results = []
    seen_urls = set()

    for query in queries:
        try:
            def do_search(q=query):
                return list(DDGS().text(q, max_results=6))
            raw = await asyncio.to_thread(do_search)
            for r in raw:
                url = r.get('href', '')
                if url and url not in seen_urls and url.startswith('http'):
                    from urllib.parse import urlparse
                    parsed_url = urlparse(url)
                    # Filter out generic SEO homepages (e.g. https://www.peoplefinder.com/)
                    if not parsed_url.path or parsed_url.path == '/':
                        continue
                    
                    # Basic trap filter for generic dynamically generated landing pages without real data
                    snippet_lower = r.get('body', '').lower()
                    if 'find people instantly' in snippet_lower or 'search for someone' in snippet_lower:
                        continue
                        
                    import re
                    if re.search(r'\b\d{2,}\+? (?:results?|records?|people named|profiles?)\b', snippet_lower):
                        continue
                    if re.match(r'^/name/[^/]+/?$', parsed_url.path):
                        continue
                        
                    seen_urls.add(url)
                    all_results.append({
                        'title': r.get('title', ''),
                        'url': url,
                        'snippet': r.get('body', '')
                    })
        except Exception as e:
            print(f'DDG search error for query {repr(query)}: {e}')
        # Polite delay between DDG queries
        await asyncio.sleep(random.uniform(0.8, 1.5))

    return all_results


# ---------------------------------------------------------------------------
# GitHub & Reddit fetchers (unchanged)
# ---------------------------------------------------------------------------

async def fetch_github(session, username):
    url = f"https://api.github.com/users/{username}"
    try:
        async with session.get(url, timeout=aiohttp.ClientTimeout(total=10)) as response:
            if response.status == 200:
                data = await response.json()
                return {"source": "GitHub", "username": username, "data": data, "status": 200}
            return {"source": "GitHub", "username": username, "error": f"Status {response.status}", "status": response.status}
    except Exception as e:
        return {"source": "GitHub", "username": username, "error": str(e), "status": "error"}


async def fetch_reddit(session, username):
    url = f"https://www.reddit.com/user/{username}/about.json"
    headers = {'User-agent': 'privAI/0.1'}
    try:
        async with session.get(url, headers=headers, timeout=aiohttp.ClientTimeout(total=10)) as response:
            if response.status == 200:
                data = await response.json()
                return {"source": "Reddit", "username": username, "data": data.get("data", {}), "status": 200}
            error_msg = "Network Blockade / Auth Required" if response.status == 403 else f"Status {response.status}"
            return {"source": "Reddit", "username": username, "error": error_msg, "status": response.status}
    except Exception as e:
        return {"source": "Reddit", "username": username, "error": str(e), "status": "error"}


# ---------------------------------------------------------------------------
# Main footprint gatherer
# ---------------------------------------------------------------------------

async def gather_public_footprint(seed_data):
    """
    Full OSINT collection: GitHub + Reddit API lookups, plus targeted
    DuckDuckGo HTML-lite searches for people-search results.
    Returns structured footprint dict.
    """
    seed_data = unwrap_seed(seed_data)
    fields = extract_seed_fields(seed_data)
    usernames = list(set(u for u in fields["usernames"] if u))

    if not usernames and not fields["name"]:
        return {"status": "No identity anchors found.", "diagnostics": {}, "results": [], "ddg_results": []}

    diagnostics = {
        "github": {"status": "unknown", "items_found": 0},
        "reddit":  {"status": "unknown", "items_found": 0},
        "duckduckgo": {"status": "unknown", "items_found": 0}
    }
    valid_results = []

    # --- GitHub + Reddit API lookups ---
    async with aiohttp.ClientSession() as session:
        tasks = []
        for username in usernames[:4]:  # cap at 4 usernames
            tasks.append(fetch_github(session, username))
            tasks.append(fetch_reddit(session, username))
        api_results = await asyncio.gather(*tasks, return_exceptions=True)

    for r in api_results:
        if isinstance(r, dict):
            source = r.get("source", "").lower()
            if source in diagnostics:
                if r.get("error"):
                    diagnostics[source]["status"] = r.get("status", "error")
                    diagnostics[source]["error"] = r.get("error")
                else:
                    diagnostics[source]["status"] = 200
                    diagnostics[source]["items_found"] += 1
                    valid_results.append(r)

    # --- Targeted DDG search for people-search pages ---
    queries = build_queries(seed_data)
    ddg_results = await run_ddg_searches(queries)

    if ddg_results:
        diagnostics["duckduckgo"]["status"] = 200
        diagnostics["duckduckgo"]["items_found"] = len(ddg_results)
    else:
        diagnostics["duckduckgo"]["status"] = 404
        diagnostics["duckduckgo"]["error"] = "No results found"

    return {
        "searched_usernames": usernames,
        "search_queries": queries,
        "diagnostics": diagnostics,
        "results": valid_results,
        "ddg_results": ddg_results,  # list of {title, url, snippet}
        "anchors": fields
    }
