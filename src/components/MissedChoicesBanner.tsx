import React from 'react';
import { MissedCreationChoicesReport, MissedChoiceItem } from '../logic/characterCompletion';

interface MissedChoicesBannerProps {
  report: MissedCreationChoicesReport;
  onNavigate?: (stepIndex: number) => void;
  onEnableEditMode: () => void;
  title?: string;
  compact?: boolean;
}

export const MissedChoicesBanner: React.FC<MissedChoicesBannerProps> = ({
  report,
  onNavigate,
  onEnableEditMode,
  title = '⚠️ Incomplete Creation & Progression Choices',
  compact = false,
}) => {
  if (!report.hasMissedChoices || report.items.length === 0) {
    return null;
  }

  const needsEditMode = report.items.some((item) => item.requiresEditMode);
  const firstItem = report.items[0];

  const handleFixItem = (item: MissedChoiceItem) => {
    if (item.requiresEditMode) {
      onEnableEditMode();
    }
    onNavigate?.(item.stepIndex);
  };

  const handleFixAll = () => {
    if (needsEditMode) {
      onEnableEditMode();
    }
    onNavigate?.(firstItem.stepIndex);
  };

  return (
    <div
      className="missed-choices-banner"
      style={{
        background: 'rgba(245, 158, 11, 0.12)',
        border: '1px solid rgba(245, 158, 11, 0.45)',
        borderRadius: '8px',
        padding: compact ? '0.75rem' : '1rem 1.25rem',
        marginTop: compact ? '0' : '1rem',
        marginBottom: compact ? '1rem' : '1.25rem',
      }}
    >
      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          flexWrap: 'wrap',
          gap: '0.5rem',
          marginBottom: '0.5rem',
        }}
      >
        <strong style={{ color: '#fbbf24', fontSize: compact ? '0.82rem' : '0.95rem' }}>{title}</strong>
        <button
          type="button"
          className="btn btn-secondary btn-sm"
          onClick={handleFixAll}
          style={{
            fontSize: compact ? '0.74rem' : '0.8rem',
            padding: '0.25rem 0.65rem',
            borderColor: 'rgba(245, 158, 11, 0.6)',
            color: '#fde68a',
          }}
        >
          {needsEditMode ? '🔓 Unlock & Fix Missing Choices' : 'Fix Missing Choices →'}
        </button>
      </div>
      <ul
        style={{
          margin: 0,
          paddingLeft: '1.15rem',
          fontSize: compact ? '0.78rem' : '0.86rem',
          color: '#fde68a',
          display: 'flex',
          flexDirection: 'column',
          gap: '0.3rem',
        }}
      >
        {report.items.map((item) => (
          <li key={item.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.5rem' }}>
            <span>{item.label}</span>
            {onNavigate && (
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => handleFixItem(item)}
                style={{ fontSize: '0.72rem', padding: '0.15rem 0.45rem', flexShrink: 0 }}
              >
                Go →
              </button>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
};
