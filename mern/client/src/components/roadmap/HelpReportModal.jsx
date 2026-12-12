import React, { useState } from 'react';
import Modal from '../common/Modal';
import Button from '../common/Button';
import { roadmapService } from '../../services/roadmapService';

/**
 * HelpReportModal.jsx — Modal for users to dispute an audit result or report a false negative.
 */
export default function HelpReportModal({ isOpen, onClose, audit, onReportSubmitted }) {
  const [reason, setReason] = useState('');
  const [selectedChecks, setSelectedChecks] = useState([]);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState(false);

  if (!audit) return null;

  const failedChecks = (audit.checkResults || []).filter(c => !c.passed);

  const toggleCheck = (key) => {
    if (selectedChecks.includes(key)) {
      setSelectedChecks(selectedChecks.filter(k => k !== key));
    } else {
      setSelectedChecks([...selectedChecks, key]);
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!reason.trim()) {
      setError('Please explain why you believe the audit evaluation is incorrect.');
      return;
    }

    try {
      setSubmitting(true);
      setError('');
      await roadmapService.fileReviewReport(
        audit._id || audit.id,
        reason.trim(),
        selectedChecks
      );
      setSuccess(true);
      if (onReportSubmitted) onReportSubmitted();
      setTimeout(() => {
        setSuccess(false);
        setReason('');
        setSelectedChecks([]);
        onClose();
      }, 2000);
    } catch (err) {
      setError(err.message || 'Failed to file report. Please try again.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal isOpen={isOpen} onClose={onClose} title="Report Review Issue">
      <div style={{ padding: '8px 4px' }}>
        <p style={{ fontSize: '0.88rem', color: 'var(--ink-soft, #64748b)', marginTop: 0, lineHeight: 1.5 }}>
          If you believe the automated audit produced a false negative or failed to recognize your project structure, report the issue below for manual staff inspection.
        </p>

        {success ? (
          <div style={{
            padding: '16px',
            backgroundColor: '#f0fdf4',
            border: '1px solid #86efac',
            borderRadius: '8px',
            color: '#166534',
            textAlign: 'center'
          }}>
            <div style={{ fontSize: '1.5rem', marginBottom: '8px' }}>🎉</div>
            <div style={{ fontWeight: 600 }}>Review Report Submitted!</div>
            <div style={{ fontSize: '0.85rem', marginTop: '4px' }}>Our reviewers will inspect your repository and update the status.</div>
          </div>
        ) : (
          <form onSubmit={handleSubmit}>
            {failedChecks.length > 0 && (
              <div style={{ marginBottom: '16px' }}>
                <label style={{ fontSize: '0.85rem', fontWeight: 600, display: 'block', marginBottom: '8px' }}>
                  Which failed check(s) do you dispute? (Optional):
                </label>
                <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                  {failedChecks.map(check => (
                    <label
                      key={check.checkKey}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: '8px',
                        fontSize: '0.83rem',
                        cursor: 'pointer'
                      }}
                    >
                      <input
                        type="checkbox"
                        checked={selectedChecks.includes(check.checkKey)}
                        onChange={() => toggleCheck(check.checkKey)}
                      />
                      <span>{check.label}</span>
                    </label>
                  ))}
                </div>
              </div>
            )}

            <div style={{ marginBottom: '16px' }}>
              <label style={{ fontSize: '0.85rem', fontWeight: 600, display: 'block', marginBottom: '6px' }}>
                Explanation / Evidence:
              </label>
              <textarea
                value={reason}
                onChange={e => setReason(e.target.value)}
                placeholder="Explain why your code satisfies the rubric (e.g. 'My source files are located in backend/ instead of src/')"
                rows={4}
                maxLength={2000}
                required
                style={{
                  width: '100%',
                  padding: '10px',
                  borderRadius: '6px',
                  border: '1px solid var(--border-soft, #cbd5e1)',
                  fontSize: '0.88rem',
                  fontFamily: 'inherit',
                  resize: 'vertical'
                }}
              />
              <div style={{ fontSize: '0.75rem', color: 'var(--ink-soft, #94a3b8)', textAlign: 'right' }}>
                {reason.length}/2000
              </div>
            </div>

            {error && (
              <div style={{
                padding: '8px 12px',
                backgroundColor: '#fef2f2',
                border: '1px solid #fecaca',
                borderRadius: '6px',
                color: '#b91c1c',
                fontSize: '0.85rem',
                marginBottom: '16px'
              }}>
                {error}
              </div>
            )}

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px' }}>
              <Button type="button" variant="secondary" onClick={onClose} disabled={submitting}>
                Cancel
              </Button>
              <Button type="submit" variant="primary" disabled={submitting}>
                {submitting ? 'Submitting Report...' : 'Submit Report'}
              </Button>
            </div>
          </form>
        )}
      </div>
    </Modal>
  );
}
