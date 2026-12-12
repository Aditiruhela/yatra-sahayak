import React, { useState, useEffect, useCallback } from 'react';
import PageContainer from '../components/layout/PageContainer';
import TaskCard from '../components/roadmap/TaskCard';
import Button from '../components/common/Button';
import Loader from '../components/common/Loader';
import { roadmapService } from '../services/roadmapService';
import { ROUTES } from '../constants/appConfig';

/**
 * RoadmapPage.jsx — Interactive Learning Roadmap with Automated GitHub Project Auditing.
 */
export default function RoadmapPage({ authUser, onNavigate, onLoginClick }) {
  const [roadmaps, setRoadmaps] = useState([]);
  const [selectedRoadmap, setSelectedRoadmap] = useState(null);
  const [progress, setProgress] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [userReports, setUserReports] = useState([]);

  // Fetch published roadmaps
  const fetchRoadmapData = useCallback(async () => {
    try {
      setLoading(true);
      setError('');
      const token = authUser?.token;
      const res = await roadmapService.getRoadmaps(token);
      const list = res.roadmaps || [];
      setRoadmaps(list);

      if (list.length > 0) {
        // Fetch full details of the first roadmap (or current selection)
        const targetSlug = selectedRoadmap?.slug || list[0].slug;
        const detailRes = await roadmapService.getRoadmapBySlug(targetSlug, token);
        setSelectedRoadmap(detailRes.roadmap);
        setProgress(detailRes.progress);
      }

      // Fetch user reports if logged in
      if (token) {
        roadmapService.getUserReports(token)
          .then(r => setUserReports(r.reports || []))
          .catch(() => {});
      }
    } catch (err) {
      console.error('[Roadmap Fetch Error]', err);
      setError(err.message || 'Failed to load roadmap. Please try again.');
    } finally {
      setLoading(false);
    }
  }, [authUser, selectedRoadmap?.slug]);

  useEffect(() => {
    fetchRoadmapData();
  }, [fetchRoadmapData]);

  const handleSelectRoadmap = async (slug) => {
    try {
      setLoading(true);
      const token = authUser?.token;
      const detailRes = await roadmapService.getRoadmapBySlug(slug, token);
      setSelectedRoadmap(detailRes.roadmap);
      setProgress(detailRes.progress);
    } catch (err) {
      setError(err.message || 'Failed to load roadmap.');
    } finally {
      setLoading(false);
    }
  };

  const handleManualComplete = async (roadmapId, taskId) => {
    const token = authUser?.token;
    if (!token) {
      if (onLoginClick) onLoginClick();
      return;
    }
    const res = await roadmapService.completeManualTask(roadmapId, taskId, token);
    if (res && res.progress) {
      setProgress(res.progress);
    }
  };

  const handleAuditComplete = (audit, updatedProgress) => {
    if (updatedProgress) {
      setProgress(updatedProgress);
    } else {
      // Re-fetch to ensure sync
      fetchRoadmapData();
    }
  };

  if (loading && !selectedRoadmap) {
    return (
      <PageContainer title="Learning Roadmap">
        <Loader message="Loading learning roadmap and tasks..." />
      </PageContainer>
    );
  }

  // Calculate completion percentage
  const tasks = selectedRoadmap?.tasks || [];
  const taskProgressList = progress?.taskProgress || [];
  const completedCount = taskProgressList.filter(tp => tp.status === 'completed').length;
  const totalCount = tasks.length;
  const percentComplete = totalCount > 0 ? Math.round((completedCount / totalCount) * 100) : 0;

  return (
    <PageContainer title="Learning Roadmap & Automated Code Audit">
      {/* Roadmap Navigation / Selector if multiple exist */}
      {roadmaps.length > 1 && (
        <div style={{ display: 'flex', gap: '8px', marginBottom: '24px', flexWrap: 'wrap' }}>
          {roadmaps.map(r => (
            <button
              key={r._id}
              onClick={() => handleSelectRoadmap(r.slug)}
              style={{
                padding: '8px 16px',
                borderRadius: '6px',
                border: r.slug === selectedRoadmap?.slug ? '2px solid #2563eb' : '1px solid #cbd5e1',
                backgroundColor: r.slug === selectedRoadmap?.slug ? '#eff6ff' : '#ffffff',
                color: r.slug === selectedRoadmap?.slug ? '#1d4ed8' : '#475569',
                fontWeight: r.slug === selectedRoadmap?.slug ? 700 : 500,
                cursor: 'pointer',
                fontSize: '0.9rem'
              }}
            >
              {r.title}
            </button>
          ))}
        </div>
      )}

      {/* Guest / Unauthenticated Banner */}
      {!authUser && (
        <div style={{
          padding: '16px 20px',
          borderRadius: '8px',
          backgroundColor: '#eff6ff',
          border: '1.5px solid #bfdbfe',
          marginBottom: '24px',
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          flexWrap: 'wrap',
          gap: '12px'
        }}>
          <div>
            <div style={{ fontWeight: 700, color: '#1e40af', fontSize: '0.95rem' }}>
              Sign in to save your progress & submit projects
            </div>
            <div style={{ fontSize: '0.85rem', color: '#3b82f6', marginTop: '2px' }}>
              Your task completions and GitHub project audits will be tracked under your profile.
            </div>
          </div>
          <Button variant="primary" onClick={onLoginClick}>
            Sign In / Register
          </Button>
        </div>
      )}

      {/* Roadmap Header & Progress Card */}
      {selectedRoadmap && (
        <div style={{
          backgroundColor: '#ffffff',
          borderRadius: '12px',
          padding: '28px',
          marginBottom: '28px',
          border: '1px solid var(--border-soft, #e2e8f0)',
          boxShadow: '0 2px 8px rgba(0,0,0,0.04)'
        }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: '16px' }}>
            <div style={{ flex: 1, minWidth: '280px' }}>
              <span style={{
                fontSize: '0.75rem',
                fontWeight: 700,
                padding: '4px 8px',
                borderRadius: '4px',
                backgroundColor: '#f1f5f9',
                color: '#475569',
                textTransform: 'uppercase',
                letterSpacing: '0.5px'
              }}>
                Curated Learning Path
              </span>
              <h2 style={{ margin: '8px 0 6px 0', fontSize: '1.6rem', color: '#0f172a' }}>
                {selectedRoadmap.title}
              </h2>
              <p style={{ margin: 0, color: '#475569', fontSize: '0.95rem', lineHeight: 1.5 }}>
                {selectedRoadmap.description}
              </p>
            </div>

            {/* Progress Meter */}
            <div style={{
              minWidth: '200px',
              backgroundColor: '#f8fafc',
              padding: '16px',
              borderRadius: '8px',
              border: '1px solid #e2e8f0'
            }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.85rem', fontWeight: 600, marginBottom: '6px' }}>
                <span style={{ color: '#334155' }}>Roadmap Progress</span>
                <span style={{ color: percentComplete === 100 ? '#16a34a' : '#2563eb' }}>
                  {percentComplete}%
                </span>
              </div>
              {/* Progress Bar */}
              <div style={{
                height: '10px',
                backgroundColor: '#e2e8f0',
                borderRadius: '999px',
                overflow: 'hidden'
              }}>
                <div style={{
                  height: '100%',
                  width: `${percentComplete}%`,
                  backgroundColor: percentComplete === 100 ? '#22c55e' : '#3b82f6',
                  borderRadius: '999px',
                  transition: 'width 0.4s ease'
                }} />
              </div>
              <div style={{ fontSize: '0.78rem', color: '#64748b', marginTop: '6px', textAlign: 'right' }}>
                {completedCount} of {totalCount} tasks completed
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Error Banner */}
      {error && (
        <div style={{
          padding: '12px 16px',
          backgroundColor: '#fef2f2',
          border: '1px solid #fecaca',
          borderRadius: '8px',
          color: '#b91c1c',
          marginBottom: '20px',
          fontSize: '0.9rem'
        }}>
          {error}
        </div>
      )}

      {/* Task List / Workflow */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
        {tasks.map(task => {
          const progressEntry = taskProgressList.find(
            tp => String(tp.taskId) === String(task._id)
          );

          return (
            <TaskCard
              key={task._id}
              task={task}
              roadmapId={selectedRoadmap._id}
              progressEntry={progressEntry}
              onCompleteManualTask={handleManualComplete}
              onAuditComplete={handleAuditComplete}
            />
          );
        })}
      </div>

      {/* User's Review Issue Reports History */}
      {authUser && userReports.length > 0 && (
        <div style={{
          marginTop: '40px',
          padding: '24px',
          borderRadius: '10px',
          backgroundColor: '#fff',
          border: '1px solid var(--border-soft, #e2e8f0)'
        }}>
          <h3 style={{ margin: '0 0 16px 0', fontSize: '1.1rem', color: '#1e293b' }}>
            📋 Your Review Issue Reports
          </h3>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
            {userReports.map(report => (
              <div
                key={report._id}
                style={{
                  padding: '12px 16px',
                  borderRadius: '6px',
                  border: '1px solid #e2e8f0',
                  backgroundColor: '#f8fafc',
                  fontSize: '0.85rem'
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '6px' }}>
                  <span style={{ fontWeight: 600, color: '#334155' }}>
                    Report for {report.auditId?.repoUrl || 'Project Audit'}
                  </span>
                  <span style={{
                    fontSize: '0.75rem',
                    fontWeight: 700,
                    padding: '2px 8px',
                    borderRadius: '4px',
                    textTransform: 'uppercase',
                    backgroundColor: report.status === 'resolved' ? '#dcfce7' : report.status === 'dismissed' ? '#fee2e2' : '#fef3c7',
                    color: report.status === 'resolved' ? '#166534' : report.status === 'dismissed' ? '#991b1b' : '#92400e'
                  }}>
                    {report.status}
                  </span>
                </div>
                <div style={{ color: '#475569', marginBottom: '4px' }}>
                  <strong>Your note:</strong> {report.reason}
                </div>
                {report.adminNotes && (
                  <div style={{ color: '#0369a1', backgroundColor: '#f0f9ff', padding: '6px 10px', borderRadius: '4px', marginTop: '6px' }}>
                    <strong>Admin response:</strong> {report.adminNotes}
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      )}
    </PageContainer>
  );
}
