"""
page_scraper.py — Playwright-based HTML fetcher and DOM text extractor.
Uses async Playwright to render JavaScript-heavy pages (data brokers, Cloudflare sites).
Applies User-Agent rotation and exponential backoff on failures.
"""
import asyncio
import random
import re
from bs4 import BeautifulSoup

# ---------------------------------------------------------------------------
# User-Agent pool — rotated randomly to reduce bot fingerprinting
# ---------------------------------------------------------------------------
USER_AGENTS = [
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36",
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/123.0.0.0 Safari/537.36",
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:125.0) Gecko/20100101 Firefox/125.0",
    "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36",
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 14_4_1) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4.1 Safari/605.1.15",
]


def _clean_html_to_text(html: str, max_chars: int = 3000) -> str:
    """
    Strip scripts, styles, nav, footer and return cleaned page text.
    Truncated to max_chars to keep LLM prompts manageable.
    """
    soup = BeautifulSoup(html, "html.parser")

    # Remove noise elements
    for tag in soup(["script", "style", "nav", "footer", "header", "noscript",
                     "iframe", "svg", "img", "form", "button", "input"]):
        tag.decompose()

    # Extract visible text, collapse whitespace
    text = soup.get_text(separator="\n", strip=True)
    text = re.sub(r"\n{3,}", "\n\n", text)
    text = re.sub(r"[ \t]{2,}", " ", text)

    return text[:max_chars].strip()


async def fetch_page(url: str, retries: int = 3, timeout_ms: int = 20000) -> dict:
    """
    Fetch a URL using async Playwright with JS rendering.
    Returns: { url, html, text, error }
    """
    try:
        from playwright.async_api import async_playwright
    except ImportError:
        return {"url": url, "html": "", "text": "", "error": "Playwright not installed"}

    user_agent = random.choice(USER_AGENTS)

    for attempt in range(retries):
        try:
            async with async_playwright() as pw:
                browser = await pw.chromium.launch(headless=True, args=["--no-sandbox"])
                context = await browser.new_context(
                    user_agent=user_agent,
                    viewport={"width": 1280, "height": 800},
                    java_script_enabled=True,
                    ignore_https_errors=True,
                )
                page = await context.new_page()

                # Block images/fonts to speed up rendering
                await page.route("**/*.{png,jpg,jpeg,gif,webp,svg,woff,woff2,ttf,otf}", lambda route: route.abort())

                await page.goto(url, wait_until="domcontentloaded", timeout=timeout_ms)

                # Small human-like delay
                await asyncio.sleep(random.uniform(1.0, 2.5))

                html = await page.content()
                await browser.close()

                text = _clean_html_to_text(html)
                return {"url": url, "html": html, "text": text, "error": None}

        except Exception as e:
            error_msg = str(e)
            if attempt < retries - 1:
                # Exponential backoff: 2s, 4s, 8s
                wait = (2 ** (attempt + 1)) + random.uniform(0, 1)
                await asyncio.sleep(wait)
            else:
                return {"url": url, "html": "", "text": "", "error": error_msg}

    return {"url": url, "html": "", "text": "", "error": "Max retries exceeded"}


async def scrape_pages(urls: list, max_pages: int = 8) -> list:
    """
    Scrape up to max_pages URLs sequentially (not parallel) to avoid bans.
    Returns list of page result dicts.
    """
    results = []
    unique_urls = list(dict.fromkeys(urls))[:max_pages]  # deduplicate, cap

    for url in unique_urls:
        result = await fetch_page(url)
        results.append(result)
        # Polite delay between requests: 1.5–3s
        await asyncio.sleep(random.uniform(1.5, 3.0))

    return results
