import React, { useState } from 'react';
import axios from 'axios';
import './NodeInspector.css';

export default function NodeInspector({ node, onClose, onStatusChange, seedData, updateSeedData, nodes, onViewModeChange, onScanComplete, onTriggerScan, isScanning }) {
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [scanResult, setScanResult] = useState(null);
  const [isEditingAnchors, setIsEditingAnchors] = useState(false);
  const [editedAnchors, setEditedAnchors] = useState('');
  const [isSaving, setIsSaving] = useState(false);
  const [llmAnalysis, setLlmAnalysis] = useState('');
  const [isAnalyzingNode, setIsAnalyzingNode] = useState(false);
  const [isGeneratingProfile, setIsGeneratingProfile] = useState(false);

  if (!node) return null;

  const unwrapSeed = (data) => {
    let current = data;
    while (current && typeof current === 'object' && !Array.isArray(current) && 'seed_data' in current && Object.keys(current).length === 1) {
      current = current.seed_data;
    }
    return current;
  };

  const displaySeed = unwrapSeed(seedData);

  const handleEditClick = () => {
    let currentData = displaySeed;
    if (typeof currentData === 'object' && currentData !== null) {
      currentData = JSON.stringify(currentData, null, 2);
    } else if (Array.isArray(currentData)) {
      currentData = currentData.join('\n');
    }
    setEditedAnchors(currentData || '');
    setIsEditingAnchors(true);
  };

  const handleAnalyzeRelevance = async () => {
    setIsAnalyzingNode(true);
    setLlmAnalysis('');
    try {
      const response = await fetch('http://localhost:5000/api/action', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ node_id: node.id, action_type: 'Analyze', node_metadata: node })
      });
      const data = await response.json();
      if (data.analysis) {
        setLlmAnalysis(data.analysis);
        if (data.auto_reject) {
            onStatusChange(node.id, 'Reject');
        }
      } else {
        setLlmAnalysis('Analysis failed.');
      }
    } catch (e) {
      setLlmAnalysis('Error connecting to backend.');
    }
    setIsAnalyzingNode(false);
  };

  const handleSaveAnchors = async () => {
    setIsSaving(true);
    try {
      let payload;
      try {
        payload = JSON.parse(editedAnchors);
      } catch {
        payload = editedAnchors;
      }
      const res = await fetch('http://localhost:5000/api/vault/seed', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
      if (res.ok) {
        if (updateSeedData) updateSeedData(payload);
        setIsEditingAnchors(false);
      }
    } catch (e) {
      console.error(e);
    } finally {
      setIsSaving(false);
    }
  };

  const isCenter = node.id === 'User Identity' || node.group === 'center';

  return (
    <div className={`node-inspector ${node ? 'open' : ''}`}>
      <div className="inspector-header">
        <h2>{isCenter ? 'User Identity' : 'Node Details'}</h2>
        <button className="close-btn" onClick={onClose}>×</button>
      </div>
      
      <div className="inspector-content">
        {isCenter ? (
          <>
            {isEditingAnchors ? (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '12px', marginBottom: '20px' }}>
                <span className="label" style={{ textTransform: 'uppercase', fontSize: '0.8rem', letterSpacing: '0.05em', color: '#9ca3af' }}>Edit Anchors (JSON or Text):</span>
                <textarea 
                  style={{ width: '100%', minHeight: '200px', background: '#374151', color: '#e5e7eb', padding: '12px', borderRadius: '8px', border: '1px solid #4b5563', fontFamily: 'monospace', fontSize: '0.9rem', resize: 'vertical' }}
                  value={editedAnchors}
                  onChange={e => setEditedAnchors(e.target.value)}
                />
                <div style={{ display: 'flex', gap: '10px' }}>
                  <button 
                    onClick={handleSaveAnchors}
                    disabled={isSaving}
                    style={{ flex: 1, background: '#10b981', color: 'white', border: 'none', padding: '10px', borderRadius: '8px', cursor: 'pointer', fontWeight: 'bold', transition: 'background 0.2s' }}
                  >
                    {isSaving ? 'Saving...' : 'Save'}
                  </button>
                  <button 
                    onClick={() => setIsEditingAnchors(false)}
                    disabled={isSaving}
                    style={{ flex: 1, background: '#4b5563', color: 'white', border: 'none', padding: '10px', borderRadius: '8px', cursor: 'pointer', fontWeight: 'bold', transition: 'background 0.2s' }}
                  >
                    Cancel
                  </button>
                </div>
              </div>
            ) : typeof displaySeed === 'string' ? (
              <div className="detail-row" style={{ flexDirection: 'column', alignItems: 'flex-start' }}>
                <span className="label" style={{ marginBottom: '8px', textTransform: 'uppercase', fontSize: '0.8rem', letterSpacing: '0.05em', color: '#9ca3af' }}>Identity Anchors & Keywords:</span>
                <ul style={{ margin: 0, paddingLeft: '20px', color: '#e5e7eb', fontSize: '0.95rem', lineHeight: '1.5' }}>
                  {displaySeed.split('\n').filter(Boolean).map((anchor, idx) => (
                    <li key={idx} className="value" style={{ marginBottom: '4px' }}>{anchor}</li>
                  ))}
                </ul>
              </div>
            ) : displaySeed?.anchors ? (
              <div className="detail-row" style={{ flexDirection: 'column', alignItems: 'flex-start' }}>
                <span className="label" style={{ marginBottom: '8px', textTransform: 'uppercase', fontSize: '0.8rem', letterSpacing: '0.05em', color: '#9ca3af' }}>Identity Anchors:</span>
                <ul style={{ margin: 0, paddingLeft: '20px', color: '#e5e7eb', fontSize: '0.95rem', lineHeight: '1.5' }}>
                  {displaySeed.anchors.map((anchor, idx) => (
                    <li key={idx} className="value" style={{ marginBottom: '4px' }}>{anchor}</li>
                  ))}
                </ul>
              </div>
            ) : (
              // Structured seed display — handles arbitrary JSON or the new dynamic fields array
              <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                {Array.isArray(displaySeed) ? (
                  // Handle the new dynamic fields format: [{key, value, searchable}]
                  displaySeed.map((field, idx) => (
                    field.value ? (
                      <div key={idx} className="detail-row" style={{ alignItems: 'flex-start', background: '#111827', padding: '8px 12px', borderRadius: '8px', border: '1px solid #374151' }}>
                        <span className="label" style={{ minWidth: '100px', flexShrink: 0, color: '#6b7280', fontSize: '0.72rem', textTransform: 'uppercase' }}>{field.key}:</span>
                        <span className="value" style={{ wordBreak: 'break-all', display: 'flex', flexDirection: 'column', color: '#f3f4f6', fontWeight: '600' }}>
                          {field.value}
                          {field.searchable === false && <span style={{ fontSize: '0.65rem', color: '#ef4444', marginTop: '4px', textTransform: 'uppercase', fontWeight: 'bold' }}>Excluded from Scans</span>}
                        </span>
                      </div>
                    ) : null
                  ))
                ) : (
                  // Handle arbitrary key/value objects
                  Object.entries(displaySeed || {}).map(([key, value], idx) => {
                    if (!value || (Array.isArray(value) && value.length === 0)) return null;
                    return (
                      <div key={idx} className="detail-row" style={{ alignItems: 'flex-start', background: '#111827', padding: '8px 12px', borderRadius: '8px', border: '1px solid #374151' }}>
                        <span className="label" style={{ minWidth: '100px', flexShrink: 0, textTransform: 'uppercase', fontSize: '0.72rem', color: '#6b7280' }}>{key.replace(/_/g, ' ')}:</span>
                        <span className="value" style={{ wordBreak: 'break-all', color: '#f3f4f6', fontWeight: '600' }}>
                          {Array.isArray(value) ? (
                            <ul style={{ margin: 0, paddingLeft: '16px' }}>
                              {value.map((v, i) => <li key={i}>{v}</li>)}
                            </ul>
                          ) : (
                            String(value)
                          )}
                        </span>
                      </div>
                    );
                  })
                )}
                
                {/* Fallback: if nothing structured found, show raw */}
                {(!displaySeed || (Array.isArray(displaySeed) && displaySeed.length === 0) || Object.keys(displaySeed).length === 0) && (
                  <div style={{ color: '#6b7280', fontSize: '0.88rem', fontStyle: 'italic' }}>
                    No structured identity data found. Try re-running onboarding.
                  </div>
                )}
              </div>
            )}
            
            {!isEditingAnchors && (
              <div style={{ marginTop: '15px', textAlign: 'center' }}>
                <button 
                  onClick={handleEditClick}
                  style={{
                    background: '#8b5cf6', color: 'white', border: 'none', padding: '10px 20px',
                    borderRadius: '8px', cursor: 'pointer', fontWeight: 'bold', width: '100%',
                    transition: 'background 0.2s', marginBottom: '10px'
                  }}
                  onMouseOver={e => e.currentTarget.style.background = '#7c3aed'}
                  onMouseOut={e => e.currentTarget.style.background = '#8b5cf6'}
                >
                  Edit Identity Anchors
                </button>
              </div>
            )}

            <div style={{ marginTop: '20px', textAlign: 'center' }}>
              <button 
                onClick={async () => {
                  setIsGeneratingProfile(true);
                  try {
                    const res = await axios.post('http://localhost:5000/api/vault/analyze-identity', { seed_data: seedData });
                    if (onScanComplete) {
                      onScanComplete(res.data);
                    }
                    onViewModeChange('feed');
                    onClose();
                  } catch (e) {
                    console.error("Error generating profile", e);
                  } finally {
                    setIsGeneratingProfile(false);
                  }
                }}
                disabled={isGeneratingProfile}
                style={{
                  background: isGeneratingProfile ? '#6b7280' : '#3b82f6', color: 'white', border: 'none', padding: '10px 20px',
                  borderRadius: '8px', cursor: isGeneratingProfile ? 'not-allowed' : 'pointer', fontWeight: 'bold', width: '100%',
                  transition: 'background 0.2s', marginBottom: '10px'
                }}
                onMouseOver={e => !isGeneratingProfile && (e.currentTarget.style.background = '#2563eb')}
                onMouseOut={e => !isGeneratingProfile && (e.currentTarget.style.background = '#3b82f6')}
              >
                {isGeneratingProfile ? 'Aggregating Profile...' : 'View Public Profile'}
              </button>

              <button 
                onClick={() => {
                  if (onTriggerScan) {
                    onTriggerScan();
                    onClose(); // Close the sidebar so they can watch the graph build!
                  }
                }}
                style={{
                  background: (isAnalyzing || isScanning) ? '#374151' : '#ef4444', color: 'white', border: 'none', padding: '10px 20px',
                  borderRadius: '8px', cursor: (isAnalyzing || isScanning) ? 'not-allowed' : 'pointer', fontWeight: 'bold', width: '100%',
                  transition: 'background 0.2s',
                }}
                onMouseOver={e => { if(!isAnalyzing && !isScanning) e.currentTarget.style.background = '#dc2626' }}
                onMouseOut={e => { if(!isAnalyzing && !isScanning) e.currentTarget.style.background = '#ef4444' }}
                disabled={isAnalyzing || isScanning}
              >
                {(isAnalyzing || isScanning) ? 'Building OSINT Tree...' : 'Run Threat & Persona Scan'}
              </button>
              
              {scanResult && (
                <div style={{ marginTop: '15px', padding: '10px', background: '#f3f4f6', borderRadius: '8px', color: '#1f2937', textAlign: 'left', fontSize: '0.9rem' }}>
                  <p><strong>Cleanliness Score:</strong> {scanResult.cleanliness_score || 45}/100</p>
                  <p><strong>Identified Personas:</strong> {scanResult.identified_personas?.join(', ') || 'Targeted Ads, Tech Enthusiast'}</p>
                  <p><strong>Actionable Redactions:</strong> {scanResult.actionable_redactions?.length || 2} found</p>
                </div>
              )}
            </div>
          </>
        ) : (
          <>
            <div className="detail-row">
              <span className="label">ID:</span>
              <span className="value">{node.id}</span>
            </div>
            <div className="detail-row">
              <span className="label">Type:</span>
              <span className="value">{node.type || 'N/A'}</span>
            </div>
            <div className="detail-row">
              <span className="label">URL:</span>
              <span className="value">{node.url || 'N/A'}</span>
            </div>
            <div className="detail-row">
              <span className="label">Source:</span>
              <span className="value">{node.source || 'N/A'}</span>
            </div>
            <div className="detail-row">
              <span className="label">Confidence Score:</span>
              <span className="value">{node.confidence_score ? `${node.confidence_score}%` : 'N/A'}</span>
            </div>
            <div className="detail-row">
              <span className="label">Exposed Data Types:</span>
              <span className="value">
                {node.data_types_exposed ? (
                  Array.isArray(node.data_types_exposed) ? node.data_types_exposed.join(', ') : node.data_types_exposed
                ) : 'N/A'}
              </span>
            </div>
            <div className="detail-row">
              <span className="label">Reputation Impact:</span>
              <span className="value">{node.reputation_impact || 'N/A'}</span>
            </div>
            {node.summary && (
              <div className="detail-row" style={{ flexDirection: 'column', alignItems: 'flex-start', gap: '5px' }}>
                <span className="label">Evidence Summary:</span>
                <span className="value" style={{ fontSize: '0.85rem', lineHeight: '1.4', fontStyle: 'italic', background: 'rgba(255,255,255,0.05)', padding: '8px', borderRadius: '4px' }}>
                  "{node.summary}"
                </span>
                
                <button 
                  onClick={handleAnalyzeRelevance}
                  disabled={isAnalyzingNode}
                  style={{
                    background: '#8b5cf6', color: 'white', border: 'none', padding: '6px 12px',
                    borderRadius: '4px', cursor: isAnalyzingNode ? 'wait' : 'pointer', fontSize: '0.8rem',
                    fontWeight: 'bold', marginTop: '5px', alignSelf: 'stretch'
                  }}
                >
                  {isAnalyzingNode ? 'Stealth Scraping Page...' : 'Deep Analyze Relevance (LLM)'}
                </button>
                
                {llmAnalysis && (
                  <div style={{
                    background: 'rgba(139, 92, 246, 0.1)', border: '1px solid #8b5cf6',
                    padding: '10px', borderRadius: '4px', fontSize: '0.85rem',
                    color: '#e5e7eb', marginTop: '10px', width: '100%',
                    boxSizing: 'border-box'
                  }}>
                    <strong style={{ color: '#c4b5fd', display: 'block', marginBottom: '5px' }}>LLM Analysis:</strong>
                    {llmAnalysis}
                  </div>
                )}
              </div>
            )}
            
            <div className="actions">
              <h3>Action</h3>
              <div className="action-toggles">
                {node.status === 'Unverified' ? (
                  <div style={{ padding: '10px', background: '#374151', borderRadius: '8px', textAlign: 'center', width: '100%' }}>
                    <p style={{ margin: '0 0 10px 0', fontSize: '0.9rem', color: '#f3f4f6' }}>Is this a match for your identity?</p>
                    <div style={{ display: 'flex', gap: '10px', justifyContent: 'center' }}>
                      <button 
                        onClick={() => onStatusChange(node.id, 'Monitor')}
                        style={{ flex: 1, background: '#10b981', color: 'white', border: 'none', padding: '8px', borderRadius: '4px', cursor: 'pointer', fontWeight: 'bold' }}
                      >✓ Approve</button>
                      <button 
                        onClick={() => onStatusChange(node.id, 'Reject')}
                        style={{ flex: 1, background: '#ef4444', color: 'white', border: 'none', padding: '8px', borderRadius: '4px', cursor: 'pointer', fontWeight: 'bold' }}
                      >✕ Reject</button>
                    </div>
                  </div>
                ) : (
                  <>
                    <button 
                      className={`toggle-btn keep ${node.status === 'Keep' ? 'active' : ''}`}
                      onClick={() => onStatusChange(node.id, 'Keep')}
                    >
                      Keep
                    </button>
                    <button 
                      className={`toggle-btn monitor ${node.status === 'Monitor' ? 'active' : ''}`}
                      onClick={() => onStatusChange(node.id, 'Monitor')}
                    >
                      Monitor
                    </button>
                    <button 
                      className={`toggle-btn redact ${node.status === 'Redact' ? 'active' : ''}`}
                      onClick={() => onStatusChange(node.id, 'Redact')}
                    >
                      Redact
                    </button>
                  </>
                )}
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
