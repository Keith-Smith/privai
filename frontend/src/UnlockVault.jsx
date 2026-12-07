import React, { useState } from 'react';
import axios from 'axios';
import './UnlockVault.css';

export default function UnlockVault({ onUnlock }) {
  const [password, setPassword] = useState('');
  const [error, setError] = useState(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setIsSubmitting(true);
    setError(null);
    try {
      const response = await axios.post('http://localhost:5000/api/vault/unlock', {
        password: password
      });
      if (response.status === 200) {
        onUnlock(response.data.seed_data);
      }
    } catch (err) {
      setError('Invalid master password. Please try again.');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="unlock-vault-container">
      <div className="glass-modal">
        <h2>Unlock Vault</h2>
        <p>Enter your master password to access PrivAI.</p>
        <form onSubmit={handleSubmit}>
          <input 
            type="password" 
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="Master Password" 
            autoFocus
            disabled={isSubmitting}
          />
          {error && <div className="error-message">{error}</div>}
          <button type="submit" disabled={isSubmitting || !password}>
            {isSubmitting ? 'Unlocking...' : 'Unlock'}
          </button>
        </form>
      </div>
    </div>
  );
}
