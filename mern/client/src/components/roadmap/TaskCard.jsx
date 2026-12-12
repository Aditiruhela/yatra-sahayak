import React, { useState } from 'react';
import ProjectSubmission from './ProjectSubmission';
import Button from '../common/Button';

/**
 * TaskCard.jsx — Displays a roadmap task module with lock/progress states and project submission.
 */
export default function TaskCard({
  task,
  roadmapId,
  progressEntry, // { status: 'locked' | 'unlocked' | 'completed', completedAt }
  onCompleteManualTask,
  onAuditComplete
}) {
  const [completing, setCompleting] = useState(false);
  const [error, setError] = useState('');

  const status = progressEntry?.status || 'locked';
  const isCompleted = status === 'completed';
  const isUnlocked = status === 'unlocked';
  const isLocked = status === 'locked';

  const handleManualComplete = async () => {
    try {
      setCompleting(true);
      setError('');
      await onCompleteManualTask(roadmapId, task._id);
    } catch (err) {
      setError(err.message || 'Failed to complete task.');
    } finally {
      setCompleting(false);
    }
  };

  return (
    <div style={{
      position: 'relative',
      borderRadius: '10px',
      border: `1.5px solid ${isCompleted ? '#86efac' : isUnlocked ? '#3b82f6' : '#e2e8f0'}`,
      backgroundColor: isLocked ? '#f8fafc' : '#ffffff',
      padding: '24px',
      boxShadow: isUnlocked ? '0 4px 12px rgba(59, 130, 246, 0.08)' : '0 1px 3px rgba(0,0,0,0.04)',
      transition: 'all 0.2s ease'
    }}>
      {/* Task Header */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: '10px', marginBottom: '12px' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
          <span style={{
            display: 'inline-flex',
            alignItems: 'center',
            justifyContent: 'center',
            width: '28px',
            height: '28px',
            borderRadius: '50%',
            backgroundColor: isCompleted ? '#22c55e' : isUnlocked ? '#3b82f6' : '#cbd5e1',
            color: '#fff',
            fontSize: '0.85rem',
            fontWeight: 700
          }}>
            {isCompleted ? '✓' : isLocked ? '🔒' : task.order}
          </span>
          <h3 style={{ margin: 0, fontSize: '1.1rem', color: isLocked ? '#64748b' : '#0f172a' }}>
            {task.title}
          </h3>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          {task.requiresProject && (
            <span style={{
              fontSize: '0.75rem',
              fontWeight: 700,
              padding: '3px 8px',
              borderRadius: '999px',
              backgroundColor: '#fef3c7',
              color: '#b45309',
              border: '1px solid #fde68a',
              textTransform: 'uppercase'
            }}>
              Milestone Project
            </span>
          )}
          {task.estimatedMinutes && (
            <span style={{ fontSize: '0.8rem', color: '#64748b' }}>
              ⏱ {task.estimatedMinutes} min
            </span>
          )}
        </div>
      </div>

      {/* Task Description */}
      <p style={{
        fontSize: '0.92rem',
        color: isLocked ? '#94a3b8' : '#334155',
        lineHeight: 1.6,
        margin: '0 0 16px 0'
      }}>
        {task.description}
      </p>

      {/* Action / State Section */}
      {task.requiresProject ? (
        // Milestone Project Submission and Audit Workflow
        <ProjectSubmission
          roadmapId={roadmapId}
          task={task}
          taskStatus={status}
          onAuditComplete={onAuditComplete}
        />
      ) : (
        // Non-Project Module Manual Completion
        <div style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          flexWrap: 'wrap',
          gap: '10px',
          paddingTop: '12px',
          borderTop: '1px solid #f1f5f9'
        }}>
          <div>
            {isCompleted ? (
              <span style={{ color: '#16a34a', fontSize: '0.88rem', fontWeight: 600 }}>
                ✅ Module Completed
              </span>
            ) : isUnlocked ? (
              <span style={{ color: '#2563eb', fontSize: '0.88rem', fontWeight: 600 }}>
                📖 In Progress — Study module material and mark as done
              </span>
            ) : (
              <span style={{ color: '#94a3b8', fontSize: '0.88rem' }}>
                🔒 Complete previous tasks to unlock
              </span>
            )}
          </div>

          {isUnlocked && (
            <Button
              type="button"
              variant="primary"
              onClick={handleManualComplete}
              disabled={completing}
              style={{ fontSize: '0.85rem', padding: '6px 16px' }}
            >
              {completing ? 'Saving...' : 'Mark as Completed ✓'}
            </Button>
          )}

          {error && (
            <div style={{ width: '100%', color: '#dc2626', fontSize: '0.82rem', marginTop: '6px' }}>
              {error}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
