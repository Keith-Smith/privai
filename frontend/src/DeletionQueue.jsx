import React from 'react';
import './DeletionQueue.css';

export default function DeletionQueue({ queue, isOpen, onClose }) {
  return (
    <div className={`deletion-queue-panel ${isOpen ? 'open' : ''}`}>
      <div className="queue-header">
        <h2>Deletion Queue</h2>
        <button className="close-btn" onClick={onClose}>×</button>
      </div>
      
      <div className="queue-content">
        {queue.length === 0 ? (
          <p className="empty-message">No deletion emails in queue.</p>
        ) : (
          queue.map((item, index) => (
            <div key={index} className="queue-item">
              <div className="item-header">
                <h3>{item.nodeId}</h3>
                <span className="status-badge">Draft Ready</span>
              </div>
              <div className="email-draft">
                <div className="email-subject"><strong>Subject:</strong> {item.email.subject || 'Data Deletion Request'}</div>
                <div className="email-body">{item.email.body || item.email}</div>
              </div>
              <div className="item-actions">
                <button className="send-btn">Send Request</button>
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  );
}
