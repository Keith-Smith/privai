import requests
import json
import uuid
import re

class OllamaService:
    def __init__(self, base_url="http://localhost:11434"):
        self.base_url = base_url
        self.model = "gemma"

    def generate_response(self, prompt):
        """Send a prompt to the local Ollama Gemma model and return the response."""
        url = f"{self.base_url}/api/generate"
        payload = {
            "model": self.model,
            "prompt": prompt,
            "stream": False,
            "format": "json",
            "options": {
                "num_ctx": 8192,
                "num_predict": 2048
            }
        }
        
        try:
            response = requests.post(url, json=payload)
            response.raise_for_status()
            result = response.json()
            return result.get('response', '')
        except requests.exceptions.RequestException as e:
            print(f"Error communicating with Ollama: {e}")
            raise Exception(f"Failed to communicate with local Ollama service: {str(e)}")

    def scan_osint(self):
        raw_texts = [
            "Jane Doe was listed as a Senior Data Scientist at TechCorp on LinkedIn. She also has a profile on GitHub contributing to open source machine learning repositories.",
            "Found an active public Twitter account @janedoe_data. She frequently tweets about coffee, her local gym in San Francisco, and retweets political opinions.",
            "Dark web data broker listing includes a record for Jane Doe containing her personal phone number, her previous home address in Seattle, and names of two family members."
        ]
        
        system_prompt = '''You are an expert data parser. Read the following raw text snippets and extract the information into a valid JSON array of objects.
For each text snippet, create exactly one JSON object with the following keys:
- "id": a unique string (generate a uuid)
- "label": a short string description like 'GitHub Profile' or 'Darkweb Listing'
- "type": must be "professional", "social", or "private"
- "url": a mock URL or "N/A"
- "source": the origin (e.g., 'LinkedIn', 'Twitter', 'Data Broker')
- "confidence_score": a number between 0 and 100
- "data_types_exposed": an array of strings representing the types of data exposed
- "reputation_impact": a string such as "low", "medium", or "high"

IMPORTANT: Output ONLY a valid JSON array of objects. Do not include any other text, explanation, or markdown blocks (e.g. no ```json). Do not wrap the JSON in any markdown. ONLY return the raw JSON array.

Raw Text Snippets:
'''
        for i, text in enumerate(raw_texts):
            system_prompt += f"{i+1}. {text}\n"

        response_text = self.generate_response(system_prompt).strip()
        
        if response_text.startswith("```json"):
            response_text = response_text[7:]
        if response_text.startswith("```"):
            response_text = response_text[3:]
        if response_text.endswith("```"):
            response_text = response_text[:-3]
            
        response_text = response_text.strip()
        
        try:
            parsed = json.loads(response_text)
            if isinstance(parsed, dict):
                for val in parsed.values():
                    if isinstance(val, list) and len(val) > 0 and isinstance(val[0], dict):
                        parsed = val
                        break
                if isinstance(parsed, dict):
                    parsed = [parsed]
            elif not isinstance(parsed, list):
                parsed = [parsed]
                
            for node in parsed:
                if not isinstance(node, dict):
                    raise ValueError(f"Expected a dictionary, but got: {type(node)}")
                if "id" not in node or not node["id"]:
                    node["id"] = str(uuid.uuid4())
            return parsed
        except Exception as e:
            print(f"Error parsing JSON from Ollama: {e}")
            print(f"Raw response: {response_text}")
            print("Falling back to mock OSINT data...")
            return [
                {
                    "id": str(uuid.uuid4()),
                    "label": "LinkedIn Profile Details",
                    "type": "professional",
                    "url": "https://linkedin.com/in/janedoe",
                    "source": "LinkedIn",
                    "confidence_score": 95,
                    "data_types_exposed": ["job_history", "education", "connections"],
                    "reputation_impact": "low"
                },
                {
                    "id": str(uuid.uuid4()),
                    "label": "Public Twitter Activity",
                    "type": "social",
                    "url": "https://twitter.com/janedoe_data",
                    "source": "Twitter",
                    "confidence_score": 88,
                    "data_types_exposed": ["opinions", "location_mentions", "interests"],
                    "reputation_impact": "medium"
                },
                {
                    "id": str(uuid.uuid4()),
                    "label": "Leaked Data Broker Record",
                    "type": "private",
                    "url": "N/A",
                    "source": "Dark Web",
                    "confidence_score": 92,
                    "data_types_exposed": ["home_address", "phone_number", "relatives"],
                    "reputation_impact": "high"
                }
            ]

    def generate_deletion_email(self, node_metadata):
        system_prompt = f'''You are a legal assistant. Draft a formal, legally demanding CCPA Data Deletion Request email based on the following metadata.
Do NOT use markdown. Return only the plain text email draft.
Metadata: {json.dumps(node_metadata)}
        '''
        response_text = self.generate_response(system_prompt).strip()
        
        # Strip markdown if any
        if response_text.startswith("```"):
            lines = response_text.split("\n")
            if len(lines) > 2:
                response_text = "\n".join(lines[1:-1])
        
        # Strip any other markdown (simple stripping)
        response_text = response_text.replace("**", "").replace("*", "").replace("##", "").replace("#", "")
        return response_text.strip()

    def synthesize_profile_report(self, seed_data, scraped_pages, search_snippets=None):
        """
        Perform LLM-based Named Entity Recognition over scraped page text and search snippets.
        Enforces strict citation — only outputs fields explicitly found in the provided context.
        Returns a structured profile report JSON.
        """
        if search_snippets is None:
            search_snippets = []
            
        # Build a compact context string from scraped pages and snippets
        pages_context = ""
        
        # Add DDG search snippets (often contain PII that the crawler couldn't reach due to Cloudflare)
        if search_snippets:
            pages_context += "--- SEARCH ENGINE SNIPPETS ---\n"
            for i, snip in enumerate(search_snippets):
                title = snip.get("title", "")
                snippet = snip.get("snippet", "")
                url = snip.get("url", "")
                if snippet:
                    pages_context += f"[Search Result {i+1} | {url}]\nTitle: {title}\nSnippet: {snippet}\n\n"
        
        for i, page in enumerate(scraped_pages):
            text = page.get("text", "").strip()
            url = page.get("url", "")
            if text and len(text) > 200: # Ignore tiny pages like "Just a moment..." Cloudflare blocks
                pages_context += f"\n--- SOURCE {i+1}: {url} ---\n{text[:2500]}"

        # Build dynamic subject schema
        # Standard fallback keys we always want
        dynamic_keys = {"full_name", "age", "date_of_birth", "phone_numbers", "email_addresses", "addresses", "relatives", "employer"}
        
        # Extract custom keys from seed_data (which could be the dynamic array format or generic dict)
        if isinstance(seed_data, list):
            for item in seed_data:
                k = item.get("key", "").strip()
                if k:
                    # Convert to snake_case for JSON schema
                    safe_key = re.sub(r'[^a-zA-Z0-9]+', '_', k.lower()).strip('_')
                    if safe_key: dynamic_keys.add(safe_key)
        elif isinstance(seed_data, dict):
            for k in seed_data.keys():
                safe_key = re.sub(r'[^a-zA-Z0-9]+', '_', str(k).lower()).strip('_')
                if safe_key and safe_key != "anchors": dynamic_keys.add(safe_key)
                
        # Build the JSON prompt snippet
        subject_schema = ",\n    ".join([f'"{k}": <array of strings>' for k in sorted(dynamic_keys)])
        
        # Build the default empty subject for fallbacks
        empty_subject = {k: [] for k in dynamic_keys}

        if not pages_context.strip():
            return {
                "subject": empty_subject,
                "general_observations": "No page text could be extracted from search results.",
                "source_citations": [],
                "recommendation": {"action": "MONITOR", "rationale": "Insufficient data to make a determination.", "risk_level": "UNKNOWN"},
                "data_quality_confidence": 0
            }

        system_prompt = f"""You are an expert OSINT analyst performing Named Entity Recognition (NER) on web-scraped text.

Your task: Extract a structured profile for the subject described in SEED DATA by reading the SCRAPED PAGE TEXT.

STRICT RULES (violations will corrupt the analysis):
1. ONLY output information you can directly find in the SCRAPED PAGE TEXT below.
2. If a field is NOT present in the text, set it to [] (an empty array).
3. IDENTITY SEPARATION: There are many people with the same name. If a scraped page mentions a location, age, or relative that contradicts the SEED DATA (e.g. Arnold MO instead of Salem AR), YOU MUST ASSUME IT IS A DIFFERENT PERSON. DO NOT merge data from different people. You must COMPLETELY DISCARD pages about other people.
4. For source_citations: ONLY include URLs that appear in the context (either Search Engine Snippets or SOURCE N). Do not invent URLs.
5. For recommendation.action: choose exactly one of "DELETE", "MONITOR", or "KEEP" based on how much PII is exposed.
6. YOU MUST return ALL dynamic custom keys requested as arrays of strings.
7. CRITICAL: You MUST populate the `subject` arrays with the data you find. DO NOT just write it in `general_observations` and leave the arrays empty! If you found a name, put it in the `full_name` array.

Return ONLY a valid JSON object with exactly these keys:
{{
  "subject": {{
    {subject_schema}
  }},
  "general_observations": <string — explain what was found, why you drew those conclusions, and you MUST explicitly name the websites (e.g. Whitepages, LinkedIn) that provided the data>,
  "source_citations": [
    {{
      "url": <exact URL from source header>,
      "site": <domain name>,
      "fields_found": <array of field names found on this page>,
      "snippet": <exact quoted text from the page that supports the findings>
    }}
  ],
  "recommendation": {{
    "action": <"DELETE" | "MONITOR" | "KEEP">,
    "rationale": <string — explain the recommendation based on what was found>,
    "risk_level": <"HIGH" | "MEDIUM" | "LOW" | "UNKNOWN">
  }},
  "data_quality_confidence": <integer 0-100 representing how confident you are in the extracted data>
}}

SEED DATA (subject identity anchors):
{json.dumps(seed_data, indent=2)}

SCRAPED PAGE TEXT:
{pages_context}
"""
        response_text = self.generate_response(system_prompt).strip()

        # Robustly extract JSON block
        match = re.search(r'\{.*\}', response_text, re.DOTALL)
        json_str = match.group(0) if match else response_text

        try:
            parsed = json.loads(json_str)
            # Enforce structure — fill missing top-level keys
            parsed.setdefault("subject", {})
            parsed.setdefault("general_observations", "Analysis complete.")
            parsed.setdefault("source_citations", [])
            parsed.setdefault("recommendation", {"action": "MONITOR", "rationale": "Insufficient data.", "risk_level": "UNKNOWN"})
            parsed.setdefault("data_quality_confidence", 0)
            return parsed
        except Exception as e:
            print(f"Error parsing profile report JSON: {e}\nRaw: {response_text[:500]}")
            return {
                "subject": empty_subject,
                "general_observations": f"LLM parsing error: {str(e)}",
                "source_citations": [],
                "recommendation": {"action": "MONITOR", "rationale": "Could not parse LLM response.", "risk_level": "UNKNOWN"},
                "data_quality_confidence": 0
            }

    def analyze_identity_footprint(self, seed_data, footprint_data):
        system_prompt = f'''You are an expert OSINT Threat Analyst. Analyze the following seed data and manually verified nodes to assess the identity footprint.
CRITICAL: The provided footprint data contains ONLY nodes that the user has manually verified and explicitly marked as Keep, Monitor, or Redact. This is the ultimate source of truth for their public profile.
Return ONLY a valid JSON object. Do not include any markdown formatting, explanations, or text outside the JSON. The JSON object must have exactly these keys:
- "exposure_score": use the deterministic_exposure_score provided in the footprint data.
- "score_rationale": a short string explaining the score based on the verified nodes.
- "inferred_sensitivities": an array of objects, each with "topic" (string) and "risk_level" (string: "high" or "low"), and optionally "source_url" (string).
- "marketing_personas": an array of objects, each with "title" (string), "category" (strictly one of: "Professional", "Regional / Community", "Privacy-Conscious"), "source_url" (URL string or null), "raw_evidence" (string), and "reasoning" (string)
- "actionable_redactions": an array of objects, each with "id" (string, e.g. "redact-01"), "severity" (string: "Low", "Medium", "High"), "description" (string), "source_platform" (string), and "recommended_action" (string)

CRITICAL ANTI-HALLUCINATION RULES:
- Base all personas, sensitivities, and redactions strictly on provided evidence in the verified nodes. Do NOT invent medical or financial data if none exists.
- Do NOT generate fake domain URLs. If a direct URL exists in the scrape payload, use it. Otherwise, set source_url to null.
- Every persona item MUST include title, category, source_url, raw_evidence, and reasoning.
- GRACEFUL FALLBACK FOR SPARSE DATA: If the only verified nodes are your basic contact info (name, address, email), do not hallucinate deep sensitivities. Instead, infer a realistic sparse persona like "Basic Public Record" or "Digital Ghost" and a sensitivity like "General Contact Info Exposure". The arrays MUST contain at least one item, but they must be realistic to the sparse data.

Seed Data: {json.dumps(seed_data)}
Verified Nodes (Footprint Data): {json.dumps(footprint_data)}
'''
        response_text = self.generate_response(system_prompt).strip()
        
        # Use regex to robustly extract JSON
        match = re.search(r'\{.*\}', response_text, re.DOTALL)
        if match:
            json_str = match.group(0)
        else:
            json_str = response_text
            
        try:
            parsed = json.loads(json_str)
            return parsed
        except Exception as e:
            print(f"Error parsing JSON from Ollama in analyze_identity_footprint: {e}")
            print(f"Raw response: {response_text}")
            return {
                "cleanliness_score": 50,
                "marketing_personas": [],
                "inferred_sensitivities": [],
                "exposed_location_vectors": [],
                "actionable_redactions": []
            }

    def analyze_node_relevance(self, node_metadata, seed_data):
        """Analyze a node's snippet against the seed data to determine relevance."""
        summary = node_metadata.get("summary", "")
        url = node_metadata.get("url", "")
        if not summary:
            return "No evidence summary available for this node to analyze."
            
        seed_str = json.dumps(seed_data, indent=2)
        
        prompt = f'''You are an elite OSINT analyst. The user has provided their core identity data (seed data).
We scraped a web result and need to know if it is a match, a false positive, or an SEO directory trap.

CORE IDENTITY DATA (Seed):
{seed_str}

WEB RESULT TO ANALYZE:
URL: {url}
Evidence Text: "{summary}"

Analyze the web result against the core identity data.
CRITICAL RULES:
1. When pointing out matches or discrepancies, you MUST explicitly quote the piece of evidence from the 'Evidence Text'. Do not hallucinate data that is not in the text.
2. If the text contains obfuscated data (e.g. k****@yahoo.com, 314-***-WKWC), state that it is a "possible partial match" rather than an "exact match".
3. Format your response with clear bullet points for Matches and Discrepancies.
4. Include the URL in your response as the source.
5. If the locations, names, or family members explicitly contradict the seed data, explicitly declare it a "False Positive" at the end.
6. Conclude with a final recommendation: Match, Partial Match, False Positive, or Unsure.
Do NOT use JSON format, return plain text formatted with markdown.'''

        url_req = f"{self.base_url}/api/generate"
        payload = {
            "model": self.model,
            "prompt": prompt,
            "stream": False,
            "options": {
                "num_ctx": 4096,
                "num_predict": 500
            }
        }
        
        try:
            response = requests.post(url_req, json=payload, timeout=30)
            response.raise_for_status()
            result = response.json()
            return result.get('response', 'Analysis failed.')
        except Exception as e:
            print(f"Error in analyze_node_relevance: {e}")
            return f"Failed to analyze relevance: {e}"

    def extract_node_entities(self, summary):
        """Extract entities like emails, names, phone numbers from a node summary."""
        prompt = f'''Extract identifying entities from the following text snippet.
Text: "{summary}"

Return ONLY a JSON array of objects. Each object should have a "type" (e.g. "Email", "Name", "Phone", "Location", "Username") and a "value".
Example: [{{"type": "Email", "value": "test@example.com"}}]'''
        
        url_req = f"{self.base_url}/api/generate"
        payload = {
            "model": self.model,
            "prompt": prompt,
            "stream": False,
            "options": { "num_predict": 300 }
        }
        
        try:
            response = requests.post(url_req, json=payload, timeout=20)
            response.raise_for_status()
            text = response.json().get('response', '')
            match = re.search(r'\[.*\]', text, re.DOTALL)
            if match:
                return json.loads(match.group(0))
            return json.loads(text)
        except:
            return []
