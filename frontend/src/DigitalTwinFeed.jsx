import React, { useState } from 'react';
import './DigitalTwinFeed.css';

export default function DigitalTwinFeed({ seedData, onViewModeChange, threatData }) {
  const [selectedEvidence, setSelectedEvidence] = useState(null);
  const [showDiagnostics, setShowDiagnostics] = useState(false);
  const [investigationData, setInvestigationData] = useState(null);
  const [isInvestigating, setIsInvestigating] = useState(false);
  const [investigationError, setInvestigationError] = useState(null);

  const runDeepInvestigation = async () => {
    setIsInvestigating(true);
    setInvestigationData(null);
    setInvestigationError(null);
    try {
      const res = await fetch('http://localhost:5000/api/vault/profile-report', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ seed_data: seedData })
      });
      const data = await res.json();
      if (data.error) throw new Error(data.error);
      setInvestigationData(data);
    } catch (e) {
      setInvestigationError(e.message);
    } finally {
      setIsInvestigating(false);
    }
  };

  if (!seedData) {
    return <div className="feed-container">Loading profile...</div>;
  }

  const unwrapSeed = (data) => {
    let current = data;
    while (current && typeof current === 'object' && !Array.isArray(current) && 'seed_data' in current && Object.keys(current).length === 1) {
      current = current.seed_data;
    }
    return current;
  };

  const displaySeed = unwrapSeed(seedData);

  const getDynamicValue = (data, keysToMatch) => {
    if (Array.isArray(data)) {
      const found = data.find(item => item.key && keysToMatch.some(k => item.key.toLowerCase().includes(k.toLowerCase())));
      return found ? found.value : null;
    }
    if (typeof data === 'object' && data !== null) {
      for (const k of keysToMatch) {
        if (data[k]) return data[k];
        if (data.seed_data && data.seed_data[k]) return data.seed_data[k];
      }
    }
    return null;
  };

  const getIdentityHeader = (data) => {
    if (typeof data === 'string') return data.split('\n')[0] || 'Primary Identity Vault';
    const dynName = getDynamicValue(data, ['name', 'full_name']);
    if (dynName) return dynName;
    const dynEmail = getDynamicValue(data, ['email']);
    if (dynEmail) return dynEmail;
    if (data?.anchors && data.anchors.length > 0) return data.anchors[0];
    return 'Primary Identity Vault';
  };

  const displayName = getIdentityHeader(displaySeed);
  const displayEmail = getDynamicValue(displaySeed, ['email']) || (typeof displaySeed === 'object' ? displaySeed?.public_contact_info?.email : null);
  const displayPhone = getDynamicValue(displaySeed, ['phone']) || (typeof displaySeed === 'object' ? displaySeed?.public_contact_info?.phone_number : null);
  const displayLocation = getDynamicValue(displaySeed, ['location', 'city', 'state']);

  let comp = [];
  let proj = [];
  if (typeof displaySeed === 'object' && !Array.isArray(displaySeed)) {
    comp = displaySeed?.core_competencies || displaySeed?.seed_data?.core_competencies || [];
    proj = displaySeed?.past_projects || displaySeed?.seed_data?.past_projects || [];
  }

  const getFallback = (arr, fallback) => (arr ? arr : fallback);
  const safeSensitivities = getFallback(threatData?.inferred_sensitivities, []);
  const safePersonas = getFallback(threatData?.marketing_personas, []);
  const safeRedactions = getFallback(threatData?.actionable_redactions, []);

  const ensureUrl = (url) => {
    if (!url || url === '#') return '#';
    return url.startsWith('http') ? url : `https://${url}`;
  };

  return (
    <div className="feed-container">
      <div className="feed-header" style={{ display: 'flex', alignItems: 'center', gap: '12px', flexWrap: 'wrap' }}>
        <button className="back-btn" onClick={() => onViewModeChange('graph')}>
          ← Back to Graph
        </button>
        <div style={{ flex: 1 }}>
          <h1 style={{ margin: 0 }}>Public Profile</h1>
          <p style={{ margin: 0 }}>Curated Digital Twin View</p>
        </div>
        <button
          onClick={runDeepInvestigation}
          disabled={isInvestigating}
          style={{
            background: isInvestigating ? '#374151' : 'linear-gradient(135deg, #7c3aed, #4f46e5)',
            color: 'white',
            border: 'none',
            borderRadius: '8px',
            padding: '10px 18px',
            fontSize: '0.9rem',
            fontWeight: 'bold',
            cursor: isInvestigating ? 'not-allowed' : 'pointer',
            display: 'flex',
            alignItems: 'center',
            gap: '8px',
            boxShadow: isInvestigating ? 'none' : '0 4px 14px rgba(124,58,237,0.4)',
            transition: 'all 0.2s ease',
            whiteSpace: 'nowrap',
            flexShrink: 0,
          }}
        >
          {isInvestigating ? '⟳ Investigating...' : '🔭 Run Deep Investigation'}
        </button>
      </div>

      <div className="feed-content">
        <div className="profile-card hero-card">
          <div className="hero-avatar">
            {displayName.charAt(0) || 'U'}
          </div>
          <div className="hero-details">
            <h2>{displayName}</h2>
            {comp.length > 0 && <h3>{comp.join(', ')}</h3>}
            <div className="hero-contact">
              {displayEmail && <span>{displayEmail}</span>}
              {displayPhone && <span>{displayPhone}</span>}
              {displayLocation && <span>{displayLocation}</span>}
            </div>
            {proj.length > 0 && <p className="hero-bio">{proj.join(' • ')}</p>}
          </div>
        </div>

        {/* Data Broker Perspective Section */}
        <div className="profile-card section-card data-broker-perspective">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <h3>Data Broker Perspective</h3>
            {threatData?.diagnostics && (
              <button 
                onClick={() => setShowDiagnostics(true)}
                style={{ background: '#374151', color: '#e5e7eb', border: '1px solid #4b5563', padding: '6px 12px', borderRadius: '4px', cursor: 'pointer', fontSize: '0.8rem' }}
              >
                Scan Diagnostics
              </button>
            )}
          </div>
          <div className="broker-content" style={{ display: 'flex', flexDirection: 'column', gap: '15px', marginTop: '15px' }}>
            <div className="broker-row" style={{ display: 'flex', gap: '15px', flexWrap: 'wrap' }}>
              <div className="broker-widget gauge" style={{ flex: 1, minWidth: '150px', background: '#f9fafb', padding: '15px', borderRadius: '8px', textAlign: 'center' }}>
                <h4 style={{ margin: '0 0 10px 0', fontSize: '0.9rem', color: '#4b5563' }}>Exposure Score</h4>
                <div className="gauge-circle" style={{ width: '80px', height: '80px', borderRadius: '50%', border: '8px solid #ef4444', display: 'flex', alignItems: 'center', justifyContent: 'center', margin: '0 auto' }}>
                  <span style={{ fontSize: '1.2rem', fontWeight: 'bold', color: '#1f2937' }}>{threatData?.exposure_score ?? 100}/100</span>
                </div>
                {threatData?.score_rationale && (
                  <p style={{ fontSize: '0.8rem', color: '#6b7280', marginTop: '10px', lineHeight: '1.4' }}>
                    {threatData.score_rationale}
                  </p>
                )}
              </div>
              <div className="broker-widget sentiments" style={{ flex: 2, minWidth: '200px', background: '#f9fafb', padding: '15px', borderRadius: '8px' }}>
                <h4 style={{ margin: '0 0 10px 0', fontSize: '0.9rem', color: '#4b5563' }}>Inferred Sentiments</h4>
                <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                  {safeSensitivities.map((sentiment, idx) => (
                    <span key={idx} style={{ background: sentiment.risk_level === 'high' ? '#fee2e2' : '#fef3c7', color: sentiment.risk_level === 'high' ? '#991b1b' : '#92400e', padding: '4px 8px', borderRadius: '4px', fontSize: '0.85rem' }}>
                      {sentiment.topic}
                      {sentiment.source_url && (
                        <span 
                          onClick={() => setSelectedEvidence({ type: 'Sentiment', title: sentiment.topic, ...sentiment })}
                          title="View evidence"
                          style={{ marginLeft: '6px', cursor: 'pointer', color: '#2563eb' }}
                        >
                          🔗
                        </span>
                      )}
                    </span>
                  ))}
                </div>
              </div>
            </div>
            
            <div className="broker-widget personas" style={{ background: '#f9fafb', padding: '15px', borderRadius: '8px' }}>
              <h4 style={{ margin: '0 0 10px 0', fontSize: '0.9rem', color: '#4b5563' }}>Personas Grid</h4>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(120px, 1fr))', gap: '10px' }}>
                {safePersonas.length === 0 ? (
                  <div style={{ color: '#059669', fontWeight: 'bold', gridColumn: '1 / -1' }}>
                    ✓ No targeted marketing personas detected.
                  </div>
                ) : (
                  safePersonas.map((persona, idx) => (
                    <div key={idx} style={{ background: '#e0e7ff', color: '#3730a3', padding: '10px', borderRadius: '6px', fontSize: '0.85rem', textAlign: 'center', display: 'flex', flexDirection: 'column', gap: '4px' }}>
                      <strong style={{ fontSize: '0.9rem' }}>{persona.title}</strong>
                      <span style={{ fontSize: '0.75rem', opacity: 0.8 }}>{persona.category}</span>
                      {persona.source_url && (
                        <span 
                          onClick={() => setSelectedEvidence({ type: 'Persona', title: persona.title, ...persona })}
                          title="View evidence"
                          style={{ cursor: 'pointer', color: '#2563eb', fontSize: '0.9rem', marginTop: '4px' }}
                        >
                          🔗 View Evidence
                        </span>
                      )}
                    </div>
                  ))
                )}
              </div>
            </div>

            <div className="broker-widget redactions" style={{ background: '#f9fafb', padding: '15px', borderRadius: '8px' }}>
              <h4 style={{ margin: '0 0 10px 0', fontSize: '0.9rem', color: '#4b5563' }}>Actionable Redactions List</h4>
              {safeRedactions.length === 0 ? (
                <div style={{ background: '#ecfdf5', color: '#065f46', padding: '15px', borderRadius: '8px', fontWeight: 'bold', display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <span style={{ fontSize: '1.2rem' }}>✓</span> No public exposure detected. No redactions required.
                </div>
              ) : (
                <ul style={{ paddingLeft: '20px', margin: '0', fontSize: '0.9rem', color: '#1f2937' }}>
                  {safeRedactions.map((redaction, idx) => {
                    const text = typeof redaction === 'string' ? redaction : redaction.description || redaction.action || 'Unknown Action';
                    const source_url = typeof redaction === 'object' ? redaction.source_url : null;
                    return (
                      <li key={idx} style={{ marginBottom: '8px', lineHeight: '1.4' }}>
                        {redaction.severity && <span style={{ marginRight: '6px', padding: '2px 6px', borderRadius: '4px', fontSize: '0.75rem', background: redaction.severity.toLowerCase() === 'high' ? '#fee2e2' : '#fef3c7', color: redaction.severity.toLowerCase() === 'high' ? '#991b1b' : '#92400e' }}>{redaction.severity}</span>}
                        {text}
                        <br/>
                        {redaction.recommended_action && <span style={{ fontSize: '0.8rem', color: '#4b5563', display: 'block', marginTop: '2px' }}>Action: {redaction.recommended_action}</span>}
                        {source_url && (
                          <span 
                            onClick={() => setSelectedEvidence({ type: 'Redaction', title: text, ...redaction })}
                            title="View evidence"
                            style={{ cursor: 'pointer', color: '#2563eb', fontSize: '0.85rem', display: 'inline-block', marginTop: '4px' }}
                          >
                            🔗 View Evidence
                          </span>
                        )}
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          </div>
        </div>

        {comp.length > 0 && (
          <div className="profile-card section-card">
            <h3>Skills & Expertise</h3>
            <div className="skills-grid">
              {comp.map((skill, index) => (
                <div key={index} className="skill-badge">{skill}</div>
              ))}
            </div>
          </div>
        )}

        {proj.length > 0 && (
          <div className="profile-card section-card">
            <h3>Past Projects / History</h3>
            <ul className="projects-list">
              {proj.map((project, index) => (
                <li key={index} className="project-item">
                  <h4>{project.name || project}</h4>
                  {project.description && <p>{project.description}</p>}
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>

      {/* ── Investigation Error ── */}
      {investigationError && (
        <div style={{ margin: '0 16px 16px', padding: '16px', background: '#7f1d1d', border: '1px solid #ef4444', borderRadius: '10px', color: '#fca5a5', fontSize: '0.9rem' }}>
          ⚠ Investigation failed: {investigationError}
        </div>
      )}

      {/* ── Skeleton Loader ── */}
      {isInvestigating && (
        <div style={{ margin: '0 16px 16px', display: 'flex', flexDirection: 'column', gap: '14px' }}>
          {[140, 90, 110].map((h, i) => (
            <div key={i} style={{ background: 'linear-gradient(90deg, #1f2937 25%, #2d3748 50%, #1f2937 75%)', borderRadius: '12px', height: `${h}px`, border: '1px solid #374151' }} />
          ))}
          <p style={{ textAlign: 'center', color: '#6b7280', fontSize: '0.85rem', margin: 0 }}>
            🔭 Playwright is scraping web sources... Please wait 30–90 seconds.
          </p>
        </div>
      )}

      {/* ── Deep Investigation Results ── */}
      {investigationData && (() => {
        const subj = investigationData.subject || {};
        const rec = investigationData.recommendation || {};
        const citations = investigationData.source_citations || [];
        const confidence = investigationData.data_quality_confidence ?? 0;
        const meta = investigationData._meta || {};
        const recColors = {
          DELETE: { bg: 'linear-gradient(135deg,#7f1d1d,#991b1b)', border: '#ef4444', badge: '#ef4444' },
          MONITOR: { bg: 'linear-gradient(135deg,#78350f,#92400e)', border: '#f59e0b', badge: '#f59e0b' },
          KEEP: { bg: 'linear-gradient(135deg,#064e3b,#065f46)', border: '#10b981', badge: '#10b981' },
        };
        const rs = recColors[rec.action] || recColors.MONITOR;
        const riskColor = { HIGH: '#ef4444', MEDIUM: '#f59e0b', LOW: '#10b981', UNKNOWN: '#6b7280' }[rec.risk_level] || '#6b7280';
        return (
          <div style={{ margin: '0 16px 16px', display: 'flex', flexDirection: 'column', gap: '14px' }}>

            {/* Subject Identity Card */}
            <div style={{ background: '#1f2937', border: '1px solid #374151', borderRadius: '14px', padding: '22px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: '18px', flexWrap: 'wrap', gap: '12px' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '14px' }}>
                  <div style={{ width: '50px', height: '50px', borderRadius: '50%', background: 'linear-gradient(135deg,#7c3aed,#4f46e5)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '1.3rem', fontWeight: 'bold', color: 'white', flexShrink: 0 }}>
                    {((Array.isArray(subj.full_name) ? subj.full_name[0] : subj.full_name) || subj.name || '?').charAt(0).toUpperCase()}
                  </div>
                  <div>
                    <h3 style={{ margin: 0, color: '#f3f4f6', fontSize: '1.1rem' }}>{(Array.isArray(subj.full_name) ? subj.full_name[0] : subj.full_name) || subj.name || 'Unknown Subject'}</h3>
                    <p style={{ margin: '2px 0 0', color: '#9ca3af', fontSize: '0.8rem' }}>Deep Investigation Report</p>
                  </div>
                </div>
                <div style={{ textAlign: 'right' }}>
                  <div style={{ fontSize: '0.72rem', color: '#6b7280', marginBottom: '3px' }}>Data Confidence</div>
                  <div style={{ fontSize: '1.5rem', fontWeight: 'bold', color: confidence > 60 ? '#10b981' : confidence > 30 ? '#f59e0b' : '#ef4444' }}>{confidence}%</div>
                </div>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: '10px' }}>
                {Object.entries(subj).map(([key, value]) => {
                  // Filter out empty arrays or falsy non-number values
                  if (value === null || value === undefined || value === '' || (Array.isArray(value) && value.length === 0)) return null;

                  // Format key: vehicle_license_plate -> Vehicle License Plate
                  const formattedKey = key
                    .replace(/_/g, ' ')
                    .replace(/\b\w/g, l => l.toUpperCase());

                  // Icon lookup
                  const iconMap = {
                    'full_name': '👤', 'name': '👤',
                    'age': '🎂',
                    'date_of_birth': '📅',
                    'phone_numbers': '📞', 'phone': '📞',
                    'email_addresses': '✉️', 'emails': '✉️',
                    'addresses': '📍', 'location': '📍',
                    'relatives': '👥',
                    'employer': '🏢',
                    'job_title': '💼',
                  };
                  const icon = iconMap[key] || '📌';
                  
                  // Value formatting
                  let displayValue;
                  if (Array.isArray(value)) {
                    displayValue = value.map((v, i) => (
                      <div key={i} style={{ color: '#c4b5fd', fontWeight: '600', fontSize: '0.9rem', wordBreak: 'break-all' }}>{v}</div>
                    ));
                  } else {
                    displayValue = <div style={{ color: '#f3f4f6', fontWeight: '600', fontSize: '0.9rem' }}>{value}</div>;
                  }

                  return (
                    <div key={key} style={{ background: '#111827', padding: '11px', borderRadius: '8px', border: '1px solid #374151', gridColumn: (Array.isArray(value) && value.length > 2) ? 'span 2' : 'auto' }}>
                      <div style={{ fontSize: '0.72rem', color: '#6b7280', marginBottom: '4px', textTransform: 'uppercase', letterSpacing: '0.05em' }}>{icon} {formattedKey}</div>
                      {displayValue}
                    </div>
                  );
                })}
              </div>

              {investigationData.general_observations && (
                <div style={{ marginTop: '14px', background: '#111827', padding: '14px', borderRadius: '8px', borderLeft: '3px solid #7c3aed' }}>
                  <div style={{ fontSize: '0.72rem', color: '#9ca3af', marginBottom: '6px', textTransform: 'uppercase', letterSpacing: '0.05em' }}>🔍 Analyst Observations</div>
                  <p style={{ margin: 0, color: '#d1d5db', fontSize: '0.88rem', lineHeight: '1.6' }}>{investigationData.general_observations}</p>
                </div>
              )}

              {meta.queries_run && (
                <div style={{ marginTop: '12px', display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                  {[
                    ['Queries', meta.queries_run?.length ?? 0],
                    ['URLs Found', meta.urls_found ?? 0],
                    ['Pages Scraped', meta.pages_scraped ?? 0],
                    ['With Content', meta.pages_with_content ?? 0],
                  ].map(([label, val]) => (
                    <span key={label} style={{ background: '#374151', padding: '4px 10px', borderRadius: '20px', fontSize: '0.78rem', color: '#9ca3af' }}>
                      <strong style={{ color: '#f3f4f6' }}>{val}</strong> {label}
                    </span>
                  ))}
                </div>
              )}
            </div>

            {/* Recommendation Badge */}
            <div style={{ background: rs.bg, border: `1px solid ${rs.border}`, borderRadius: '14px', padding: '18px' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '14px', flexWrap: 'wrap' }}>
                <div style={{ fontSize: '2.2rem' }}>{rec.action === 'DELETE' ? '🗑️' : rec.action === 'KEEP' ? '✅' : '👁️'}</div>
                <div style={{ flex: 1 }}>
                  <div style={{ display: 'flex', gap: '8px', marginBottom: '6px', flexWrap: 'wrap', alignItems: 'center' }}>
                    <span style={{ background: rs.badge, color: '#000', fontWeight: 'bold', padding: '3px 10px', borderRadius: '20px', fontSize: '0.85rem', letterSpacing: '0.06em' }}>{rec.action || 'MONITOR'}</span>
                    <span style={{ background: riskColor, color: '#000', fontWeight: 'bold', padding: '3px 8px', borderRadius: '20px', fontSize: '0.78rem' }}>{rec.risk_level || 'UNKNOWN'} RISK</span>
                  </div>
                  <p style={{ margin: 0, color: 'rgba(255,255,255,0.85)', fontSize: '0.88rem', lineHeight: '1.5' }}>{rec.rationale || 'No rationale provided.'}</p>
                </div>
              </div>
            </div>

            {/* Source Citations */}
            <div style={{ background: '#1f2937', border: '1px solid #374151', borderRadius: '14px', padding: '20px' }}>
              <h4 style={{ margin: '0 0 14px', color: '#f3f4f6', fontSize: '0.95rem' }}>
                📎 Source Citations {citations.length > 0 ? `(${citations.length})` : ''}
              </h4>
              {citations.length === 0 ? (
                <div style={{ color: '#6b7280', fontSize: '0.88rem', textAlign: 'center', padding: '16px' }}>
                  📭 No citations extracted. Sites may have blocked the scraper or returned empty pages.
                </div>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                  {citations.map((cite, i) => {
                    let hostname = cite.url;
                    try { hostname = new URL(cite.url).hostname; } catch {}
                    return (
                      <div key={i} style={{ background: '#111827', border: '1px solid #374151', borderRadius: '10px', padding: '13px' }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '6px', flexWrap: 'wrap', gap: '6px' }}>
                          <span style={{ fontWeight: 'bold', color: '#60a5fa', fontSize: '0.88rem' }}>{cite.site || hostname}</span>
                          <div style={{ display: 'flex', gap: '4px', flexWrap: 'wrap' }}>
                            {(cite.fields_found || []).map((f, fi) => (
                              <span key={fi} style={{ background: '#374151', color: '#9ca3af', padding: '2px 7px', borderRadius: '10px', fontSize: '0.73rem' }}>{f}</span>
                            ))}
                          </div>
                        </div>
                        {cite.snippet && (
                          <p style={{ margin: '0 0 8px', color: '#d1d5db', fontSize: '0.84rem', fontStyle: 'italic', lineHeight: '1.5', borderLeft: '2px solid #4b5563', paddingLeft: '10px' }}>"{cite.snippet}"</p>
                        )}
                        {cite.url && (
                          <a href={cite.url} target="_blank" rel="noreferrer" style={{ color: '#7c3aed', fontSize: '0.78rem', textDecoration: 'none', wordBreak: 'break-all' }}>
                            ↗ {cite.url}
                          </a>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

          </div>
        );
      })()}

      {selectedEvidence && (

        <div style={{ position: 'fixed', top: 0, left: 0, width: '100vw', height: '100vh', background: 'rgba(0,0,0,0.6)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 9999 }}>
          <div style={{ background: '#1f2937', color: '#f3f4f6', padding: '24px', borderRadius: '12px', maxWidth: '500px', width: '90%', boxShadow: '0 10px 25px rgba(0,0,0,0.5)', border: '1px solid #374151' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: '16px' }}>
              <h3 style={{ margin: 0, color: '#60a5fa' }}>{selectedEvidence.type}: {selectedEvidence.title}</h3>
              <button onClick={() => setSelectedEvidence(null)} style={{ background: 'transparent', color: '#9ca3af', border: 'none', fontSize: '1.2rem', cursor: 'pointer' }}>×</button>
            </div>
            
            <div style={{ marginBottom: '16px' }}>
              <h4 style={{ margin: '0 0 8px 0', fontSize: '0.9rem', color: '#9ca3af', textTransform: 'uppercase' }}>Reasoning</h4>
              <p style={{ margin: 0, fontSize: '0.95rem', lineHeight: '1.5', background: '#111827', padding: '12px', borderRadius: '6px', borderLeft: '3px solid #3b82f6' }}>
                {selectedEvidence.reasoning || 'No reasoning provided.'}
              </p>
            </div>

            <div style={{ marginBottom: '16px' }}>
              <h4 style={{ margin: '0 0 8px 0', fontSize: '0.9rem', color: '#9ca3af', textTransform: 'uppercase' }}>Raw Evidence</h4>
              <p style={{ margin: 0, fontSize: '0.9rem', fontFamily: 'monospace', background: '#374151', padding: '12px', borderRadius: '6px', color: '#d1d5db' }}>
                {selectedEvidence.raw_evidence || 'No raw evidence snippet available.'}
              </p>
            </div>

            <div style={{ marginTop: '20px', textAlign: 'right' }}>
              {selectedEvidence.source_url ? (
                <a 
                  href={ensureUrl(selectedEvidence.source_url)} 
                  target="_blank" 
                  rel="noreferrer" 
                  style={{ display: 'inline-block', background: '#2563eb', color: 'white', padding: '8px 16px', borderRadius: '6px', textDecoration: 'none', fontSize: '0.9rem', fontWeight: 'bold' }}
                >
                  Open Source URL ↗
                </a>
              ) : (
                <span style={{ display: 'inline-block', background: '#374151', color: '#9ca3af', padding: '8px 16px', borderRadius: '6px', fontSize: '0.9rem', fontWeight: 'bold' }}>
                  No external URL available
                </span>
              )}
            </div>
          </div>
        </div>
      )}

      {showDiagnostics && threatData?.diagnostics && (
        <div style={{ position: 'fixed', top: 0, left: 0, width: '100vw', height: '100vh', background: 'rgba(0,0,0,0.6)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 9999 }}>
          <div style={{ background: '#1f2937', color: '#f3f4f6', padding: '24px', borderRadius: '12px', maxWidth: '400px', width: '90%', boxShadow: '0 10px 25px rgba(0,0,0,0.5)', border: '1px solid #374151' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px' }}>
              <h3 style={{ margin: 0, color: '#e5e7eb' }}>Scan Diagnostics</h3>
              <button onClick={() => setShowDiagnostics(false)} style={{ background: 'transparent', color: '#9ca3af', border: 'none', fontSize: '1.2rem', cursor: 'pointer' }}>×</button>
            </div>
            
            <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
              {Object.entries(threatData.diagnostics).map(([api, info]) => (
                <div key={api} style={{ background: '#374151', padding: '12px', borderRadius: '8px' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '8px' }}>
                    <strong style={{ textTransform: 'capitalize', color: '#f3f4f6' }}>{api}</strong>
                    <span style={{ 
                      background: info.status === 200 ? '#064e3b' : '#7f1d1d', 
                      color: info.status === 200 ? '#34d399' : '#fca5a5', 
                      padding: '2px 8px', borderRadius: '12px', fontSize: '0.8rem', fontWeight: 'bold' 
                    }}>
                      {info.status}
                    </span>
                  </div>
                  {info.error ? (
                    <div style={{ fontSize: '0.85rem', color: '#fca5a5' }}>{info.error}</div>
                  ) : (
                    <div style={{ fontSize: '0.85rem', color: '#9ca3af' }}>Items Found: {info.items_found}</div>
                  )}
                </div>
              ))}
            </div>
            
            <button 
              onClick={() => setShowDiagnostics(false)}
              style={{ width: '100%', marginTop: '20px', background: '#4b5563', color: 'white', border: 'none', padding: '10px', borderRadius: '6px', cursor: 'pointer', fontWeight: 'bold' }}
            >
              Close
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
