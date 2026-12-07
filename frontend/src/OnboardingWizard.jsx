import React, { useState } from 'react';
import axios from 'axios';
import './OnboardingWizard.css';

const UNSEARCHABLE_CATEGORIES = ['ssn', 'social_security', 'drivers_license', 'password', 'pin', 'dl', 'credit_card'];

function isConfidential(key) {
  const k = key.toLowerCase();
  return UNSEARCHABLE_CATEGORIES.some(bad => k.includes(bad));
}

export default function OnboardingWizard({ onComplete }) {
  const [step, setStep] = useState(1);
  const [password, setPassword] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState(null);

  // Dynamic fields state
  const [fields, setFields] = useState([
    { id: 1, key: 'Full Name', value: '', searchable: true, locked: false },
    { id: 2, key: 'Location (City, State)', value: '', searchable: true, locked: false },
  ]);
  const [nextId, setNextId] = useState(3);
  const [newFieldKey, setNewFieldKey] = useState('');

  const handleNext = (e) => {
    e.preventDefault();
    if (!password) {
      setError('Password is required.');
      return;
    }
    setError(null);
    setStep(2);
  };

  const addField = (keyName) => {
    if (!keyName.trim()) return;
    const isConf = isConfidential(keyName);
    setFields([...fields, { 
      id: nextId, 
      key: keyName, 
      value: '', 
      searchable: !isConf, 
      locked: isConf 
    }]);
    setNextId(nextId + 1);
    setNewFieldKey('');
  };

  const updateField = (id, fieldKey, val) => {
    setFields(fields.map(f => {
      if (f.id === id) {
        return { ...f, [fieldKey]: val };
      }
      return f;
    }));
  };

  const removeField = (id) => {
    setFields(fields.filter(f => f.id !== id));
  };

  const handleFileUpload = (e) => {
    const file = e.target.files[0];
    if (file) {
      const reader = new FileReader();
      reader.onload = (event) => {
        try {
          const json = JSON.parse(event.target.result);
          const newFields = [];
          let currentId = nextId;
          
          if (Array.isArray(json) && json.length > 0 && ('key' in json[0] || 'value' in json[0])) {
            // Support ideal_doxx_template.json format [{key: "...", value: "...", searchable: true}]
            json.forEach(item => {
              const k = item.key || '';
              const v = item.value || '';
              const isConf = isConfidential(k);
              const search = item.searchable !== undefined ? item.searchable : !isConf;
              newFields.push({ id: currentId++, key: k, value: String(v), searchable: search, locked: isConf });
            });
          } else {
            // Flatten generic JSON object into fields array
            const flatten = (obj, prefix = '') => {
              for (const [k, v] of Object.entries(obj)) {
                if (typeof v === 'object' && v !== null) {
                  if (Array.isArray(v)) {
                    v.forEach((item, idx) => {
                      if (typeof item !== 'object') {
                        const fieldName = `${prefix}${k}[${idx}]`;
                        const isConf = isConfidential(fieldName);
                        newFields.push({ id: currentId++, key: fieldName, value: String(item), searchable: !isConf, locked: isConf });
                      }
                    });
                  } else {
                    flatten(v, `${prefix}${k}.`);
                  }
                } else {
                  const fieldName = `${prefix}${k}`;
                  const isConf = isConfidential(fieldName);
                  newFields.push({ id: currentId++, key: fieldName, value: String(v), searchable: !isConf, locked: isConf });
                }
              }
            };
            flatten(json);
          }
          
          setFields([...fields, ...newFields]);
          setNextId(currentId);
          e.target.value = null; // reset file input
        } catch (err) {
          setError('Invalid JSON file.');
        }
      };
      reader.readAsText(file);
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setIsSubmitting(true);
    setError(null);
    try {
      // Validate
      if (fields.filter(f => f.value.trim()).length === 0) {
        throw new Error('Please provide at least one anchor.');
      }

      // Convert dynamic fields back to a format the backend expects
      const seedData = fields.filter(f => f.value.trim()).map(f => ({
        key: f.key.trim(),
        value: f.value.trim(),
        searchable: f.searchable
      }));

      await axios.post('http://localhost:5000/api/vault/setup', {
        password,
        seed_data: seedData
      });
      onComplete();
    } catch (err) {
      setError(err.response?.data?.error || err.message || 'Error setting up vault.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const inputStyle = {
    flex: 1,
    background: '#1e293b',
    color: '#e2e8f0',
    border: '1px solid #334155',
    borderRadius: '6px',
    padding: '8px 12px',
    fontSize: '0.95rem',
    outline: 'none',
  };
  
  const labelStyle = {
    fontSize: '0.8rem',
    fontWeight: '600',
    color: '#94a3b8',
    textTransform: 'uppercase',
    letterSpacing: '0.06em',
  };

  return (
    <div className="onboarding-container">
      <div className="glass-modal" style={{ maxWidth: '650px' }}>
        <h2>Welcome to PrivAI</h2>
        <p>Set up your local privacy vault.</p>

        {error && <div className="error-message">{error}</div>}

        {step === 1 && (
          <form onSubmit={handleNext}>
            <h3>Step 1: Set Master Password</h3>
            <p>This password will encrypt all your local identity data.</p>
            <input
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Master Password"
              autoFocus
              style={{ ...inputStyle, width: '100%', padding: '10px 14px', marginTop: '4px' }}
            />
            <button type="submit" disabled={!password} style={{ marginTop: '16px' }}>Next</button>
          </form>
        )}

        {step === 2 && (
          <form onSubmit={handleSubmit}>
            <h3>Step 2: Dynamic Identity Anchors</h3>
            <p style={{ fontSize: '0.88rem', color: '#94a3b8', marginBottom: '16px' }}>
              Add specific OSINT anchors. Toggle "Include in Web Scans" OFF for highly sensitive data like SSNs or DLs.
            </p>

            <div style={{ maxHeight: '350px', overflowY: 'auto', paddingRight: '10px', marginBottom: '16px', display: 'flex', flexDirection: 'column', gap: '12px' }}>
              {fields.map((field, index) => (
                <div key={field.id} style={{ display: 'flex', alignItems: 'center', gap: '10px', background: '#0f172a', padding: '10px', borderRadius: '8px', border: '1px solid #1e293b' }}>
                  
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '4px', flex: 1 }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                      <span style={labelStyle}>{field.key}</span>
                      <button type="button" onClick={() => removeField(field.id)} style={{ background: 'transparent', color: '#ef4444', padding: '0', fontSize: '0.8rem' }}>Remove</button>
                    </div>
                    <input
                      type="text"
                      value={field.value}
                      onChange={e => updateField(field.id, 'value', e.target.value)}
                      placeholder={`Enter ${field.key}...`}
                      style={inputStyle}
                    />
                  </div>

                  <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', minWidth: '90px' }}>
                    <label style={{ fontSize: '0.7rem', color: '#64748b', marginBottom: '4px' }}>Web Scan</label>
                    <label className="switch" style={{ opacity: field.locked ? 0.5 : 1 }}>
                      <input 
                        type="checkbox" 
                        checked={field.searchable} 
                        disabled={field.locked}
                        onChange={e => updateField(field.id, 'searchable', e.target.checked)} 
                      />
                      <span className="slider round"></span>
                    </label>
                    {field.locked && <span style={{ fontSize: '0.65rem', color: '#ef4444', marginTop: '2px' }}>Locked (Safe)</span>}
                  </div>
                </div>
              ))}
            </div>

            <div style={{ display: 'flex', gap: '10px', alignItems: 'center', marginBottom: '20px', background: '#1e293b', padding: '10px', borderRadius: '8px' }}>
              <select 
                value={newFieldKey} 
                onChange={(e) => {
                  if (e.target.value === 'custom') {
                    const customKey = prompt("Enter custom field name:");
                    if (customKey) addField(customKey);
                  } else if (e.target.value) {
                    addField(e.target.value);
                  }
                  e.target.value = '';
                }}
                style={{ ...inputStyle, padding: '8px', cursor: 'pointer' }}
              >
                <option value="">+ Add Anchor Type...</option>
                <option value="Email Address">Email Address</option>
                <option value="Phone Number">Phone Number</option>
                <option value="Username / Handle">Username / Handle</option>
                <option value="Website URL">Website URL</option>
                <option value="Last 4 SSN">Last 4 SSN</option>
                <option value="Driver's License">Driver's License</option>
                <option value="custom">Custom Field...</option>
              </select>
              
              <div style={{ color: '#94a3b8', fontSize: '0.8rem' }}>OR</div>
              
              <label style={{ cursor: 'pointer', background: '#3b82f6', color: 'white', padding: '8px 12px', borderRadius: '6px', fontSize: '0.9rem', fontWeight: 'bold' }}>
                Upload JSON
                <input type="file" accept=".json" onChange={handleFileUpload} style={{ display: 'none' }} />
              </label>
            </div>

            <div style={{ display: 'flex', gap: '10px' }}>
              <button type="button" onClick={() => setStep(1)} style={{ background: '#475569' }}>Back</button>
              <button type="submit" disabled={isSubmitting || !password}>
                {isSubmitting ? 'Setting up...' : 'Complete Setup'}
              </button>
            </div>
            {!password && <div style={{ color: '#ef4444', marginTop: '10px', fontSize: '0.9rem' }}>Warning: Password state lost. Please go back to Step 1.</div>}
          </form>
        )}
      </div>
    </div>
  );
}

