import React from 'react';

/**
 * AuditStatus.jsx — Renders visual status indicator, banner, and summary for an audit.
 */
export default function AuditStatus({ status, summaryFeedback, passedChecks, totalChecks, attemptNumber }) {
  if (!status || status === 'NOT_SUBMITTED') {
    return (
      <div style={{
        padding: '12px 16px',
        borderRadius: '8px',
        backgroundColor: 'var(--surface-subtle, #f8f9fa)',
        border: '1px solid var(--border-soft, #e2e8f0)',
        fontSize: '0.9rem',
        color: 'var(--ink-soft, #64748b)',
        display: 'flex',
        alignItems: 'center',
        gap: '8px'
      }}>
        <span>📌</span>
        <span><strong>Status:</strong> Not submitted yet. Push your project to GitHub and submit the repo URL below.</span>
      </div>
    );
  }

  if (status === 'PENDING' || status === 'AUDITING') {
    return (
      <div style={{
        padding: '16px',
        borderRadius: '8px',
        backgroundColor: '#eff6ff',
        border: '1px solid #bfdbfe',
        color: '#1e40af',
        display: 'flex',
        alignItems: 'center',
        gap: '12px'
      }}>
        <div style={{
          width: '20px',
          height: '20px',
          border: '3px solid #bfdbfe',
          borderTopColor: '#2563eb',
          borderRadius: '50%',
          animation: 'spin 1s linear infinite'
        }} />
        <div>
          <div style={{ fontWeight: 600, fontSize: '0.95rem' }}>
            {status === 'AUDITING' ? 'Automated Code Audit in Progress...' : 'Submission Queued for Audit'}
          </div>
          <div style={{ fontSize: '0.85rem', color: '#3b82f6', marginTop: '2px' }}>
            Inspecting repository structure, files, and rubric criteria (Attempt #{attemptNumber || 1})
          </div>
        </div>
      </div>
    );
  }

  if (status === 'ACCEPTED') {
    return (
      <div style={{
        padding: '16px 20px',
        borderRadius: '8px',
        backgroundColor: '#f0fdf4',
        border: '1.5px solid #86efac',
        color: '#166534'
      }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '8px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
            <span style={{ fontSize: '1.3rem' }}>✅</span>
            <div>
              <div style={{ fontWeight: 700, fontSize: '1.05rem', color: '#15803d' }}>
                AUDIT ACCEPTED • Project Verified!
              </div>
              <div style={{ fontSize: '0.85rem', color: '#166534', marginTop: '2px' }}>
                Passed {passedChecks}/{totalChecks} checks (Attempt #{attemptNumber || 1}) • Next roadmap module unlocked
              </div>
            </div>
          </div>
          <span style={{
            fontSize: '0.8rem',
            fontWeight: 700,
            padding: '4px 10px',
            borderRadius: '999px',
            backgroundColor: '#22c55e',
            color: '#fff',
            textTransform: 'uppercase'
          }}>
            Completed
          </span>
        </div>
        {summaryFeedback && (
          <div style={{
            marginTop: '12px',
            paddingTop: '10px',
            borderTop: '1px solid #bbf7d0',
            fontSize: '0.88rem',
            lineHeight: 1.5,
            whiteSpace: 'pre-line'
          }}>
            {summaryFeedback}
          </div>
        )}
      </div>
    );
  }

  if (status === 'CHANGES_REQUIRED') {
    return (
      <div style={{
        padding: '16px 20px',
        borderRadius: '8px',
        backgroundColor: '#fffbeb',
        border: '1.5px solid #fde68a',
        color: '#92400e'
      }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '8px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
            <span style={{ fontSize: '1.3rem' }}>⚠️</span>
            <div>
              <div style={{ fontWeight: 700, fontSize: '1.05rem', color: '#b45309' }}>
                CHANGES REQUIRED • Next Module Locked
              </div>
              <div style={{ fontSize: '0.85rem', color: '#92400e', marginTop: '2px' }}>
                Passed {passedChecks}/{totalChecks} checks (Attempt #{attemptNumber || 1}) • Update repository to satisfy rubric
              </div>
            </div>
          </div>
          <span style={{
            fontSize: '0.8rem',
            fontWeight: 700,
            padding: '4px 10px',
            borderRadius: '999px',
            backgroundColor: '#f59e0b',
            color: '#fff',
            textTransform: 'uppercase'
          }}>
            Needs Revision
          </span>
        </div>
        {summaryFeedback && (
          <div style={{
            marginTop: '12px',
            paddingTop: '10px',
            borderTop: '1px solid #fef3c7',
            fontSize: '0.88rem',
            lineHeight: 1.5,
            whiteSpace: 'pre-line'
          }}>
            {summaryFeedback}
          </div>
        )}
      </div>
    );
  }

  if (status === 'AUDIT_FAILED') {
    return (
      <div style={{
        padding: '16px 20px',
        borderRadius: '8px',
        backgroundColor: '#fef2f2',
        border: '1.5px solid #fecaca',
        color: '#991b1b'
      }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
          <span style={{ fontSize: '1.3rem' }}>❌</span>
          <div>
            <div style={{ fontWeight: 700, fontSize: '1.05rem', color: '#b91c1c' }}>
              AUDIT ERROR • Evaluation Incomplete
            </div>
            <div style={{ fontSize: '0.85rem', color: '#991b1b', marginTop: '2px' }}>
              Could not inspect repository (Attempt #{attemptNumber || 1})
            </div>
          </div>
        </div>
        {summaryFeedback && (
          <div style={{
            marginTop: '12px',
            paddingTop: '10px',
            borderTop: '1px solid #fee2e2',
            fontSize: '0.88rem',
            lineHeight: 1.5
          }}>
            {summaryFeedback}
          </div>
        )}
      </div>
    );
  }

  return null;
}
