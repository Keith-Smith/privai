import sqlite3
import os
import json

DB_PATH = os.path.join(os.path.dirname(__file__), 'nodes.db')

class DatabaseService:
    def __init__(self):
        self._init_db()

    def _get_conn(self):
        return sqlite3.connect(DB_PATH)

    def _init_db(self):
        conn = self._get_conn()
        cursor = conn.cursor()
        cursor.execute('''
            CREATE TABLE IF NOT EXISTS nodes (
                id TEXT PRIMARY KEY,
                label TEXT,
                group_name TEXT,
                status TEXT,
                confidence_score INTEGER,
                radius INTEGER,
                url TEXT,
                type TEXT,
                source TEXT,
                reputation_impact TEXT,
                summary TEXT,
                data_types_exposed TEXT,
                email_draft TEXT
            )
        ''')
        conn.commit()
        conn.close()

    def save_node(self, node: dict):
        conn = self._get_conn()
        cursor = conn.cursor()
        
        data_types = node.get("data_types_exposed", [])
        if isinstance(data_types, list):
            data_types = json.dumps(data_types)
            
        cursor.execute('''
            INSERT INTO nodes (
                id, label, group_name, status, confidence_score, radius, url, type, source, reputation_impact, summary, data_types_exposed, email_draft
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            ON CONFLICT(id) DO UPDATE SET
                label=excluded.label,
                group_name=excluded.group_name,
                status=excluded.status,
                confidence_score=excluded.confidence_score,
                radius=excluded.radius,
                url=excluded.url,
                type=excluded.type,
                source=excluded.source,
                reputation_impact=excluded.reputation_impact,
                summary=excluded.summary,
                data_types_exposed=excluded.data_types_exposed,
                email_draft=excluded.email_draft
        ''', (
            node.get("id"),
            node.get("label"),
            node.get("group"),
            node.get("status"),
            node.get("confidence_score"),
            node.get("radius"),
            node.get("url"),
            node.get("type"),
            node.get("source"),
            node.get("reputation_impact"),
            node.get("summary"),
            data_types,
            node.get("email_draft")
        ))
        conn.commit()
        conn.close()

    def get_all_nodes(self):
        conn = self._get_conn()
        conn.row_factory = sqlite3.Row
        cursor = conn.cursor()
        cursor.execute('SELECT * FROM nodes')
        rows = cursor.fetchall()
        conn.close()
        
        nodes = []
        for row in rows:
            node = dict(row)
            # rename group_name back to group
            node["group"] = node.pop("group_name")
            
            try:
                node["data_types_exposed"] = json.loads(node["data_types_exposed"]) if node["data_types_exposed"] else []
            except:
                node["data_types_exposed"] = []
            nodes.append(node)
        return nodes

    def clear_all(self):
        conn = self._get_conn()
        cursor = conn.cursor()
        cursor.execute('DELETE FROM nodes')
        conn.commit()
        conn.close()
