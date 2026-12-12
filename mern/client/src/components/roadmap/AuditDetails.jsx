import React, { useState } from 'react';

/**
 * AuditDetails.jsx — Displays granular rubric check results, evidence,
 * commit SHA pinning, and action triggers (e.g. reporting an issue).
 */
export default function AuditDetails({ audit, onOpenReportModal }) {
  const [isOpen, setIsOpen] = useState(true);

  if (!audit || !audit.checkResults || audit.checkResults.length === 0) {
    return null;
  }

  const { checkResults, commitSha, attemptNumber, repoUrl } = audit;

  return (
    <div style={{
      marginTop: '16px',
      border: '1px solid var(--border-soft, #e2e8f0)',
      borderRadius: '8px',
      overflow: 'hidden',
      backgroundColor: '#fff'
    }}>
      {/* Header bar with toggle */}
      <div
        onClick={() => setIsOpen(!isOpen)}
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          padding: '12px 16px',
          backgroundColor: 'var(--surface-subtle, #f8fafc)',
          cursor: 'pointer',
          userSelect: 'none',
          borderBottom: isOpen ? '1px solid var(--border-soft, #e2e8f0)' : 'none'
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          <span style={{ fontSize: '0.85rem' }}>{isOpen ? '▼' : '▶'}</span>
          <span style={{ fontWeight: 600, fontSize: '0.9rem', color: 'var(--ink-rich, #1e293b)' }}>
            Evaluation Rubric Breakdown ({checkResults.filter(c => c.passed).length}/{checkResults.length} Passed)
          </span>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: '12px', fontSize: '0.8rem', color: 'var(--ink-soft, #64748b)' }}>
          {commitSha && (
            <span title={`Audit pinned to commit: ${commitSha}`}>
              SHA: <code style={{ backgroundColor: '#f1f5f9', padding: '2px 5px', borderRadius: '4px' }}>{commitSha.substring(0, 7)}</code>
            </span>
          )}
          <span>Attempt #{attemptNumber || 1}</span>
        </div>
      </div>

      {/* Expanded check list */}
      {isOpen && (
        <div style={{ padding: '16px' }}>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
            {checkResults.map((check, idx) => (
              <div
                key={check.checkKey || idx}
                style={{
                  display: 'flex',
                  alignItems: 'flex-start',
                  gap: '12px',
                  padding: '12px',
                  borderRadius: '6px',
                  backgroundColor: check.passed ? '#f8fafc' : '#fef2f2',
                  border: `1px solid ${check.passed ? '#e2e8f0' : '#fecaca'}`
                }}
              >
                <div style={{ fontSize: '1.2rem', lineHeight: 1 }}>
                  {check.passed ? '✅' : '❌'}
                </div>
                <div style={{ flex: 1 }}>
                  <div style={{
                    fontWeight: 600,
                    fontSize: '0.88rem',
                    color: check.passed ? '#1e293b' : '#991b1b'
                  }}>
                    {check.label}
                  </div>

                  {check.evidence && (
                    <div style={{
                      fontSize: '0.8rem',
                      color: 'var(--ink-soft, #64748b)',
                      marginTop: '4px'
                    }}>
                      <strong>Evidence:</strong> {check.evidence}
                    </div>
                  )}

                  {!check.passed && check.feedback && (
                    <div style={{
                      fontSize: '0.82rem',
                      color: '#b91c1c',
                      backgroundColor: '#fff',
                      padding: '6px 10px',
                      borderRadius: '4px',
                      marginTop: '6px',
                      border: '1px dashed #fca5a5'
                    }}>
                      <strong>Action required:</strong> {check.feedback}
                    </div>
                  )}
                </div>
              </div>
            ))}
          </div>

          {/* Footer toolbar: repo link and report review issue button */}
          <div style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            marginTop: '16px',
            paddingTop: '12px',
            borderTop: '1px solid var(--border-soft, #f1f5f9)',
            flexWrap: 'wrap',
            gap: '8px'
          }}>
            <a
              href={repoUrl}
              target="_blank"
              rel="noopener noreferrer"
              style={{
                fontSize: '0.82rem',
                color: '#2563eb',
                textDecoration: 'none',
                display: 'inline-flex',
                alignItems: 'center',
                gap: '4px'
              }}
            >
              <span>🔗 View Repository</span> ↗
            </a>

            <button
              type="button"
              onClick={onOpenReportModal}
              style={{
                fontSize: '0.8rem',
                color: 'var(--ink-soft, #64748b)',
                background: 'none',
                border: '1px dashed #cbd5e1',
                borderRadius: '6px',
                padding: '4px 10px',
                cursor: 'pointer',
                display: 'inline-flex',
                alignItems: 'center',
                gap: '4px'
              }}
              title="If you believe this automated audit produced a false negative"
            >
              <span>💬 Disagree with review? Report issue</span>
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
