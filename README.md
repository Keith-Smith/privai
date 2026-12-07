# privAI

A **local-first personal OSINT exposure scanner and encrypted identity vault** powered by `Flask`, `Playwright`, `DuckDuckGo`, `D3.js`, and local **Ollama** (`Gemma`) inference.

## Key Capabilities

- **Encrypted Identity Vault (`backend/services/vault_service.py`):** Encrypts personal identity anchors at rest using `PBKDF2-HMAC-SHA256` (`600,000` iterations) and `Fernet`, keeping decrypted anchors strictly in memory while unlocked.
- **Search Guardrails & Stealth Scraping (`osint_scraper.py`, `page_scraper.py`):** Explicitly blacklists non-searchable sensitive categories (SSN, driver's license, passwords, payment cards) from outbound queries, checks public profiles/search snippets, and scrapes target pages sequentially via headless `Playwright`.
- **Interactive Exposure Graph & CCPA Redaction (`frontend/`, `ollama_service.py`):** Visualizes discovered nodes in a `React 19` + `D3 v7` force-directed graph, performs local LLM relevance/false-positive analysis, and drafts CCPA deletion requests.

## Quick Start

1. Copy `seed_template.example.json` for testing (never commit real `.local.json` files or `.enc` vaults).
2. Start the backend and frontend:

```powershell
cd backend
pip install -r requirements.txt
python app.py
```

```powershell
cd frontend
npm install
npm run dev
```
