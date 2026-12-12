import React, { useState, useEffect } from 'react';
import AuditStatus from './AuditStatus';
import AuditDetails from './AuditDetails';
import HelpReportModal from './HelpReportModal';
import Button from '../common/Button';
import { roadmapService } from '../../services/roadmapService';

/**
 * ProjectSubmission.jsx — Interactive project submission and audit card.
 */
export default function ProjectSubmission({
  roadmapId,
  task,
  taskStatus, // 'locked' | 'unlocked' | 'completed'
  onAuditComplete
}) {
  const [repoUrl, setRepoUrl] = useState('');
  const [loading, setLoading] = useState(false);
  const [fetchingStatus, setFetchingStatus] = useState(false);
  const [audit, setAudit] = useState(null);
  const [error, setError] = useState('');
  const [showReportModal, setShowReportModal] = useState(false);
  const [showResubmitForm, setShowResubmitForm] = useState(false);

  // Fetch initial audit status for this task
  useEffect(() => {
    let isMounted = true;
    if (task && task._id) {
      setFetchingStatus(true);
      roadmapService.getLatestAuditStatus(task._id)
        .then(res => {
          if (isMounted && res.audit) {
            setAudit(res.audit);
            if (res.audit.repoUrl) {
              setRepoUrl(res.audit.repoUrl);
            }
          }
        })
        .catch(() => {
          // Ignore error if not logged in or no submission
        })
        .finally(() => {
          if (isMounted) setFetchingStatus(false);
        });
    }
    return () => { isMounted = false; };
  }, [task]);

  const validateUrl = (url) => {
    if (!url || !url.trim()) return 'GitHub repository URL is required.';
    const cleaned = url.trim();
    if (!/^(?:https?:\/\/)?(?:www\.)?github\.com\/[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+(?:\/)?$/.test(cleaned)) {
      return 'Invalid URL format. Expected: https://github.com/owner/repository';
    }
    return null;
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    const validationError = validateUrl(repoUrl);
    if (validationError) {
      setError(validationError);
      return;
    }

    try {
      setLoading(true);
      setError('');
      // Optimistically show AUDITING state
      setAudit(prev => ({
        ...(prev || {}),
        status: 'AUDITING',
        repoUrl: repoUrl.trim(),
        attemptNumber: (prev?.attemptNumber || 0) + 1
      }));

      const res = await roadmapService.submitProjectAudit(roadmapId, task._id, repoUrl.trim());
      if (res && res.audit) {
        setAudit(res.audit);
        setShowResubmitForm(false);
        if (onAuditComplete) {
          onAuditComplete(res.audit, res.progress);
        }
      }
    } catch (err) {
      setError(err.message || 'Audit submission failed. Please ensure the repository is public and accessible.');
      // Re-fetch status to ensure UI is in sync
      try {
        const latest = await roadmapService.getLatestAuditStatus(task._id);
        if (latest.audit) setAudit(latest.audit);
      } catch {
        // ignore
      }
    } finally {
      setLoading(false);
    }
  };

  const isLocked = taskStatus === 'locked';
  const isAccepted = audit?.status === 'ACCEPTED' || taskStatus === 'completed';
  const isAuditing = loading || audit?.status === 'AUDITING';

  if (isLocked) {
    return (
      <div style={{
        padding: '16px',
        borderRadius: '8px',
        backgroundColor: '#f8fafc',
        border: '1px solid #e2e8f0',
        color: '#64748b',
        display: 'flex',
        alignItems: 'center',
        gap: '10px',
        fontSize: '0.9rem'
      }}>
        <span style={{ fontSize: '1.2rem' }}>🔒</span>
        <div>
          <strong>Project Submission Locked:</strong> Complete the preceding roadmap tasks to unlock this project assignment and submit your GitHub repository.
        </div>
      </div>
    );
  }

  return (
    <div style={{
      border: '1px solid var(--border-soft, #e2e8f0)',
      borderRadius: '8px',
      padding: '20px',
      backgroundColor: '#fff',
      boxShadow: '0 1px 3px rgba(0,0,0,0.05)'
    }}>
      {/* Rubric evaluation criteria preview */}
      {task.rubricId && task.rubricId.checks && (
        <div style={{
          marginBottom: '16px',
          padding: '12px 16px',
          backgroundColor: '#f8fafc',
          borderRadius: '6px',
          border: '1px solid #e2e8f0'
        }}>
          <div style={{ fontWeight: 600, fontSize: '0.85rem', color: '#334155', marginBottom: '6px' }}>
            📋 Evaluation Rubric Requirements ({task.rubricId.passThreshold || 80}% minimum score to pass):
          </div>
          <ul style={{ margin: 0, paddingLeft: '20px', fontSize: '0.82rem', color: '#475569', lineHeight: 1.6 }}>
            {task.rubricId.checks.map(c => (
              <li key={c.checkKey}>
                <strong>{c.label}</strong> {c.required && <span style={{ color: '#dc2626' }}>(Required)</span>}
              </li>
            ))}
          </ul>
        </div>
      )}

      {/* Audit Status Banner */}
      <AuditStatus
        status={audit?.status || 'NOT_SUBMITTED'}
        summaryFeedback={audit?.summaryFeedback}
        passedChecks={audit?.passedChecks}
        totalChecks={audit?.totalChecks}
        attemptNumber={audit?.attemptNumber}
      />

      {/* Granular check details */}
      {audit && audit.checkResults && (
        <AuditDetails
          audit={audit}
          onOpenReportModal={() => setShowReportModal(true)}
        />
      )}

      {/* Submission / Resubmission Input Form */}
      {(!isAccepted || showResubmitForm) && !isAuditing && (
        <form onSubmit={handleSubmit} style={{ marginTop: '20px' }}>
          <div style={{ marginBottom: '12px' }}>
            <label style={{ display: 'block', fontSize: '0.88rem', fontWeight: 600, marginBottom: '6px', color: '#1e293b' }}>
              {audit ? 'Resubmit GitHub Repository URL:' : 'Submit Public GitHub Repository URL:'}
            </label>
            <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
              <input
                type="url"
                value={repoUrl}
                onChange={e => {
                  setRepoUrl(e.target.value);
                  setError('');
                }}
                placeholder="https://github.com/your-username/your-project"
                required
                disabled={loading}
                style={{
                  flex: 1,
                  minWidth: '240px',
                  padding: '10px 14px',
                  borderRadius: '6px',
                  border: `1.5px solid ${error ? '#ef4444' : '#cbd5e1'}`,
                  fontSize: '0.9rem',
                  fontFamily: 'inherit'
                }}
              />
              <Button type="submit" variant="primary" disabled={loading}>
                {loading ? 'Auditing Code...' : audit ? 'Fix & Resubmit' : 'Submit for Automated Audit'}
              </Button>
            </div>
          </div>

          <div style={{ fontSize: '0.78rem', color: '#64748b' }}>
            💡 Repository must be <strong>public</strong>. The automated audit will inspect required files, directories, dependencies, and code structure against the project rubric.
          </div>

          {error && (
            <div style={{
              marginTop: '10px',
              padding: '8px 12px',
              backgroundColor: '#fef2f2',
              border: '1px solid #fecaca',
              borderRadius: '6px',
              color: '#b91c1c',
              fontSize: '0.85rem'
            }}>
              {error}
            </div>
          )}
        </form>
      )}

      {/* Button to toggle resubmit form if already accepted */}
      {isAccepted && !showResubmitForm && (
        <div style={{ marginTop: '16px', display: 'flex', justifyContent: 'flex-end' }}>
          <button
            type="button"
            onClick={() => setShowResubmitForm(true)}
            style={{
              fontSize: '0.82rem',
              color: '#475569',
              background: 'none',
              border: '1px solid #cbd5e1',
              borderRadius: '6px',
              padding: '6px 12px',
              cursor: 'pointer'
            }}
          >
            🔄 Resubmit an Updated Repository
          </button>
        </div>
      )}

      {/* Help / Review Issue Report Modal */}
      <HelpReportModal
        isOpen={showReportModal}
        onClose={() => setShowReportModal(false)}
        audit={audit}
        onReportSubmitted={() => {
          // re-check status if needed
        }}
      />
    </div>
  );
}
