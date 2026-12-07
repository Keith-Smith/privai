from flask import Flask, jsonify, request
from flask_cors import CORS
from services.ollama_service import OllamaService
from services.vault_service import VaultService
from services.database_service import DatabaseService
import uuid
import asyncio
from services.osint_scraper import gather_public_footprint, build_queries, run_ddg_searches
from services.page_scraper import scrape_pages

app = Flask(__name__)
CORS(app)
ollama_service = OllamaService()
vault_service = VaultService()
database_service = DatabaseService()

import threading
import time

scan_state = {
    "is_running": False,
    "nodes": [{"id": "User Identity", "group": "center", "radius": 45, "status": "Keep", "label": "User Identity"}],
    "links": []
}

# Pre-load persisted nodes from the database if they exist
try:
    persisted_nodes = database_service.get_all_nodes()
    if persisted_nodes:
        # Keep User Identity as root
        scan_state["nodes"] = [{"id": "User Identity", "group": "center", "radius": 45, "status": "Keep", "label": "User Identity"}]
        for n in persisted_nodes:
            if n["id"] != "User Identity":
                scan_state["nodes"].append(n)
                scan_state["links"].append({"source": "User Identity", "target": n["id"]})
except Exception as e:
    print(f"Failed to load persisted nodes: {e}")

@app.route('/api/nodes', methods=['GET'])
def get_nodes():
    nodes = database_service.get_all_nodes()
    return jsonify({"nodes": nodes})

@app.route('/api/nodes', methods=['POST'])
def save_node():
    node_data = request.json
    database_service.save_node(node_data)
    return jsonify({"status": "success"})

@app.route('/api/nodes', methods=['DELETE'])
def clear_nodes():
    database_service.clear_all()
    return jsonify({"status": "success"})

@app.route('/api/scan', methods=['GET', 'POST'])
def get_scan():
    """Mock OSINT scan endpoint (legacy, keep for compatibility if needed)."""
    return jsonify({
        "nodes": scan_state["nodes"],
        "links": scan_state["links"]
    })

@app.route('/api/scan/start', methods=['POST'])
def start_scan():
    data = request.json
    seed_data = data.get('seed_data')
    if not seed_data:
        return jsonify({"error": "No seed_data provided"}), 400
        
    if scan_state["is_running"]:
        return jsonify({"status": "already running"})
        
    scan_state["is_running"] = True
    scan_state["nodes"] = [{"id": "User Identity", "group": "center", "radius": 45, "status": "Keep", "label": "User Identity"}]
    scan_state["links"] = []
    
    def background_scan(seed):
        try:
            loop = asyncio.new_event_loop()
            asyncio.set_event_loop(loop)
            live_footprint_data = loop.run_until_complete(gather_public_footprint(seed))
            
            for r in live_footprint_data.get("results", []):
                time.sleep(1)
                source = r.get("source", "Unknown").lower()
                username = r.get("username", "")
                data = r.get("data", {})
                
                url = ""
                summary = ""
                if source == "github":
                    url = data.get("html_url", f"https://github.com/{username}")
                    summary = f"Bio: {data.get('bio', 'None')} | Company: {data.get('company', 'None')} | Public Repos: {data.get('public_repos', 0)}"
                elif source == "reddit":
                    url = f"https://www.reddit.com/user/{username}"
                    summary = f"Total Karma: {data.get('total_karma', 0)}"
                    
                node_id = f"{source}_{uuid.uuid4().hex[:6]}"
                scan_state["nodes"].append({
                    "id": node_id,
                    "label": f"{source.capitalize()} Profile",
                    "group": "Social" if source in ["reddit", "twitter", "github"] else "Professional",
                    "status": "Unverified",
                    "confidence_score": 85,
                    "radius": 35,
                    "url": url,
                    "type": "Social/Dev Account",
                    "source": source.capitalize(),
                    "data_types_exposed": ["Username", "Public Activity"],
                    "reputation_impact": "Low",
                    "summary": summary
                })
                scan_state["links"].append({"source": "User Identity", "target": node_id})
                
            anchors = live_footprint_data.get("anchors", {})
            target_name = (anchors.get("name") or "").lower()
            target_loc = (anchors.get("location") or "").lower()
            other_anchors = [str(a).lower() for a in anchors.get("searchable_anchors", [])]
            
            for r in live_footprint_data.get("ddg_results", []):
                time.sleep(0.8)
                
                # Dynamic Confidence Scoring
                snippet_text = (r.get("snippet", "") + " " + r.get("title", "")).lower()
                score = 45 # Base score
                if target_name and target_name in snippet_text: score += 25
                if target_loc and any(part in snippet_text for part in target_loc.split() if len(part) > 2): score += 15
                
                matches = 0
                for a in other_anchors:
                    if a and len(a) > 3 and a in snippet_text:
                        matches += 1
                
                score += (matches * 10)
                score = min(score, 98) # Cap at 98%
                
                node_id = f"ddg_{uuid.uuid4().hex[:6]}"
                scan_state["nodes"].append({
                    "id": node_id,
                    "label": r.get("title", "Web Result")[:25] + "...",
                    "group": "Private",
                    "status": "Unverified",
                    "confidence_score": score,
                    "radius": 30,
                    "url": r.get("url", ""),
                    "type": "Public Web Record",
                    "source": "DuckDuckGo",
                    "data_types_exposed": ["Name", "Possible Location", "Context"],
                    "reputation_impact": "Moderate",
                    "summary": r.get("snippet", "")
                })
                scan_state["links"].append({"source": "User Identity", "target": node_id})
        finally:
            scan_state["is_running"] = False
            
    threading.Thread(target=background_scan, args=(seed_data,)).start()
    return jsonify({"status": "started"})

@app.route('/api/scan/status', methods=['GET'])
def get_scan_status():
    return jsonify(scan_state)

@app.route('/api/osint', methods=['GET'])
def get_mock_osint():
    """Mock OSINT generator returning dummy JSON records."""
    mock_data = {
        "Professional": [
            {"source": "LinkedIn", "data": "Senior Software Engineer at Tech Corp"},
            {"source": "GitHub", "data": "Active contributor to open-source python projects"}
        ],
        "Social": [
            {"source": "Twitter", "data": "Follows AI and ML topics, recent posts about data privacy"},
            {"source": "Reddit", "data": "Active in r/machinelearning and r/privacy"}
        ],
        "Private": [
            {"source": "DataBroker", "data": "Home address: 123 Privacy Ln, Springfield"},
            {"source": "PublicRecords", "data": "Registered voter, past address in Seattle"}
        ]
    }
    return jsonify(mock_data)

@app.route('/api/analyze', methods=['POST'])
def analyze_with_ollama():
    """Endpoint to analyze data using local Ollama Gemma instance."""
    data = request.json
    prompt = data.get('prompt', '')
    if not prompt:
        return jsonify({"error": "No prompt provided"}), 400
        
    try:
        response = ollama_service.generate_response(prompt)
        return jsonify({"response": response})
    except Exception as e:
        return jsonify({"error": str(e)}), 500

@app.route('/api/vault/status', methods=['GET'])
def get_vault_status():
    return jsonify(vault_service.status())

@app.route('/api/vault/setup', methods=['POST'])
def setup_vault():
    data = request.json
    password = data.get('password')
    seed_data = data.get('seed_data')
    if not password or not seed_data:
        return jsonify({"error": "Missing password or seed_data"}), 400
    try:
        vault_service.setup(password, seed_data)
        return jsonify({"status": "setup complete"})
    except Exception as e:
        return jsonify({"error": str(e)}), 500

@app.route('/api/vault/unlock', methods=['POST'])
def unlock_vault():
    data = request.json
    password = data.get('password')
    if not password:
        return jsonify({"error": "No password provided"}), 400
    
    try:
        seed_data = vault_service.unlock(password)
        return jsonify({
            'status': 'success',
            'seed_data': seed_data
        })
    except ValueError as e:
        return jsonify({"error": str(e)}), 401
    except Exception as e:
        return jsonify({"error": str(e)}), 500

@app.route('/api/vault/wipe', methods=['POST'])
def wipe_vault():
    try:
        vault_service.wipe()
        database_service.clear_all()
        return jsonify({"status": "wiped"})
    except Exception as e:
        return jsonify({"error": str(e)}), 500

@app.route('/api/vault/seed', methods=['PUT'])
def update_seed():
    data = request.json
    if not data:
        return jsonify({"error": "No seed_data provided"}), 400
    try:
        updated_seed = vault_service.update_seed(data)
        return jsonify({"status": "success", "seed_data": updated_seed})
    except ValueError as e:
        return jsonify({"error": str(e)}), 401
    except Exception as e:
        return jsonify({"error": str(e)}), 500

@app.route('/api/action', methods=['POST'])
def handle_action():
    data = request.json
    node_id = data.get('node_id')
    action_type = data.get('action_type')
    node_metadata = data.get('node_metadata', {})
    
    if not action_type:
        return jsonify({"error": "No action_type provided"}), 400
        
    try:
        result = {"status": "success", "action": action_type, "node_id": node_id}
        if action_type == 'Analyze':
            seed_data = vault_service.status().get('seed_data', {})
            from services.osint_scraper import unwrap_seed
            unwrapped_seed = unwrap_seed(seed_data)
            
            # Upgrade: Try to stealth scrape the full page text
            url = node_metadata.get('url')
            if url:
                from services.page_scraper import fetch_page
                import asyncio
                try:
                    page_data = asyncio.run(fetch_page(url))
                    full_text = page_data.get('text', '')
                    if full_text and len(full_text) > 100:
                        node_metadata["summary"] = f"[FULL PAGE SCRAPE]\n{full_text}"
                except Exception as e:
                    print(f"Stealth scrape failed for {url}: {e}")
                    
            analysis = ollama_service.analyze_node_relevance(node_metadata, unwrapped_seed)
            result["analysis"] = analysis
            
            # Check for False Positive flag
            if "False Positive" in analysis or "FALSE POSITIVE" in analysis.upper():
                result["auto_reject"] = True
            else:
                result["auto_reject"] = False
        elif action_type == 'Redact':
            email_draft = ollama_service.generate_deletion_email(node_metadata)
            result["email_draft"] = email_draft
        elif action_type in ['Monitor', 'Keep']:
            summary = node_metadata.get("summary")
            if summary:
                entities = ollama_service.extract_node_entities(summary)
                sub_nodes = []
                for idx, ent in enumerate(entities):
                    sub_nodes.append({
                        "id": f"sub_{uuid.uuid4().hex[:6]}",
                        "label": str(ent.get("value", ""))[:25],
                        "group": "Private",
                        "status": "Unverified",
                        "confidence_score": 90,
                        "radius": 20,
                        "type": str(ent.get("type", "Extracted Entity")),
                        "source": "Extracted from Evidence",
                        "data_types_exposed": [str(ent.get("type", "Data"))],
                        "reputation_impact": "Unknown",
                        "parent_id": node_id
                    })
                result["sub_nodes"] = sub_nodes
                
        # If the action is a status change, update the metadata and save to DB
        if action_type in ['Keep', 'Monitor', 'Redact', 'Reject']:
            node_metadata['status'] = action_type
            if action_type == 'Redact' and 'email_draft' in result:
                node_metadata['email_draft'] = result['email_draft']
            database_service.save_node(node_metadata)
            
            # Update the in-memory scan_state if it exists so it stays synced
            for n in scan_state["nodes"]:
                if n["id"] == node_id:
                    n["status"] = action_type
                    
        return jsonify(result)
    except Exception as e:
        import traceback
        traceback.print_exc()
        return jsonify({"error": str(e)}), 500

@app.route('/api/vault/analyze-identity', methods=['POST'])
def analyze_identity():
    data = request.json
    seed_data = data.get('seed_data')
    
    if not seed_data:
        return jsonify({"error": "Missing seed_data"}), 400
        
    try:
        # Fetch verified nodes from the database
        all_nodes = database_service.get_all_nodes()
        verified_nodes = [n for n in all_nodes if n.get('status') in ['Keep', 'Monitor', 'Redact']]
        
        # Calculate exposure score based on verified nodes
        score = 100
        for n in verified_nodes:
            if n.get('status') == 'Redact':
                score -= 15
            elif n.get('status') == 'Keep':
                score -= 10
            elif n.get('status') == 'Monitor':
                score -= 5
                
        exposure_score = max(0, min(100, score))
        
        # If no verified nodes, the score is 100 and we provide a clean payload
        combined_data = {
            "verified_nodes": verified_nodes,
            "deterministic_exposure_score": exposure_score
        }
        
        result = ollama_service.analyze_identity_footprint(seed_data, combined_data)
        result["diagnostics"] = {"items_found": len(verified_nodes)}
        return jsonify(result)
    except Exception as e:
        import traceback
        traceback.print_exc()
        return jsonify({"error": str(e)}), 500

@app.route('/api/vault/profile-report', methods=['POST'])
def generate_profile_report():
    """Deep investigation: build targeted queries, scrape pages via Playwright, synthesize profile report."""
    data = request.json
    seed_data = data.get('seed_data')
    if not seed_data:
        return jsonify({"error": "Missing seed_data"}), 400

    try:
        # 1. Build targeted search queries from identity anchors
        queries = build_queries(seed_data)

        # 2. Run DDG HTML-lite searches to collect result URLs
        ddg_results = asyncio.run(run_ddg_searches(queries))
        urls = [r["url"] for r in ddg_results if r.get("url", "").startswith("http")]

        # 3. Scrape pages with Playwright (sequential, polite delays, max 8 pages)
        scraped_pages = asyncio.run(scrape_pages(urls, max_pages=8))

        # 4. Strip pages that returned errors or no text, and fiercely pre-filter them!
        raw_pages = [p for p in scraped_pages if p.get("text") and not p.get("error")]
        
        good_pages = []
        # Gather all highly-specific non-name anchors to verify identity
        anchors_to_check = []
        if isinstance(seed_data, dict):
            loc = seed_data.get('location', '')
            if loc:
                # Add city
                anchors_to_check.append(loc.split(',')[0].strip().lower())
                # Add state with padded spaces to prevent substring matching
                if ',' in loc:
                    state = loc.split(',')[1].strip().lower()
                    anchors_to_check.append(f" {state} ")
            
            for email in seed_data.get('emails', []):
                anchors_to_check.append(email.lower())
                
            for phone in seed_data.get('phone_numbers', []):
                # Only use the full 10 digit string (stripped of non-digits)
                import re
                digits = re.sub(r'\D', '', phone)
                if len(digits) >= 10:
                    anchors_to_check.append(digits[-10:])
                    
        for p in raw_pages:
            text_lower = p.get("text", "").lower()
            import re
            text_lower_digits = re.sub(r'\D', '', text_lower)
            
            # Must match at least ONE strong non-name anchor to be considered the same person
            is_match = False
            for a in anchors_to_check:
                if not a: continue
                if a.isdigit() and len(a) >= 10:
                    if a in text_lower_digits:
                        is_match = True
                        break
                else:
                    if a in text_lower:
                        is_match = True
                        break
                        
            if not anchors_to_check or is_match:
                good_pages.append(p)

        good_snippets = []
        for r in ddg_results:
            text_lower = r.get("snippet", "").lower()
            text_lower_digits = re.sub(r'\D', '', text_lower)
            is_match = False
            for a in anchors_to_check:
                if not a: continue
                if a.isdigit() and len(a) >= 10:
                    if a in text_lower_digits:
                        is_match = True
                        break
                else:
                    if a in text_lower:
                        is_match = True
                        break
            if not anchors_to_check or is_match:
                good_snippets.append(r)

        # 5. LLM-based NER synthesis over scraped text AND search snippets
        report = ollama_service.synthesize_profile_report(seed_data, good_pages, search_snippets=good_snippets)

        # Attach diagnostic metadata
        report["_meta"] = {
            "queries_run": queries,
            "urls_found": len(urls),
            "pages_scraped": len(scraped_pages),
            "pages_with_content": len(good_pages),
            "ddg_snippets": ddg_results[:10]
        }
        return jsonify(report)
    except Exception as e:
        import traceback
        traceback.print_exc()
        return jsonify({"error": str(e)}), 500


if __name__ == '__main__':
    app.run(debug=True, port=5000)
