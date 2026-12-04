import React, { useState, useEffect } from 'react';
import { useCharacter } from '../contexts/CharacterContext';
import { computeLevelUpPreview, getAbilityCompletionSummary } from '../logic/levelUp';
import { ORIGINS } from '../data/origins';
import { RACES } from '../data/races';

interface LevelUpModalProps {
  isOpen: boolean;
  onClose: () => void;
  onLevelUpConfirmed?: () => void;
}

export const LevelUpModal: React.FC<LevelUpModalProps> = ({ isOpen, onClose, onLevelUpConfirmed }) => {
  const { state, dispatch } = useCharacter();
  const currentLevel = state.identity?.level ?? state.level ?? 1;
  const maxNextLevel = Math.min(20, currentLevel + 1);

  const [hpChoice, setHpChoice] = useState<'average' | 'roll'>('average');
  const [targetLevel, setTargetLevel] = useState<number>(maxNextLevel);
  const [rolledValue, setRolledValue] = useState<number | null>(null);
  const [rolledHps, setRolledHps] = useState<Record<number, number>>({});

  useEffect(() => {
    if (isOpen) {
      setTargetLevel(Math.min(20, currentLevel + 1));
      setRolledValue(null);
      setRolledHps({});
    }
  }, [isOpen, currentLevel]);

  if (!isOpen) return null;

  const clampedTarget = Math.min(20, Math.max(maxNextLevel, targetLevel));
  const preview = computeLevelUpPreview(state, ORIGINS, {
    racesData: RACES,
    targetLevel: clampedTarget,
  });
  const missingBeforeLevelUp = getAbilityCompletionSummary(state);

  const handleRollDie = () => {
    if (preview.levelsGained <= 1) {
      const roll = Math.floor(Math.random() * preview.hd) + 1;
      setRolledValue(roll);
      return;
    }
    const nextRolls: Record<number, number> = {};
    for (let lvl = preview.currentLevel + 1; lvl <= preview.targetLevel; lvl++) {
      nextRolls[lvl] = Math.floor(Math.random() * preview.hd) + 1;
    }
    setRolledHps(nextRolls);
  };

  const computeRolledHpTotal = (): number => {
    if (preview.levelsGained <= 1) {
      return rolledValue != null
        ? Math.max(1, rolledValue + preview.vitMod) + preview.toughnessBonus
        : preview.averageHpGain;
    }
    let total = 0;
    const perLevelAvg = preview.perLevelAverageHpGain;
    for (let lvl = preview.currentLevel + 1; lvl <= preview.targetLevel; lvl++) {
      const roll = rolledHps[lvl];
      total += roll != null
        ? Math.max(1, roll + preview.vitMod) + preview.toughnessBonus
        : perLevelAvg;
    }
    return total;
  };

  const calculatedRollGain = computeRolledHpTotal();

  const activeHpGain = hpChoice === 'average' ? preview.averageHpGain : calculatedRollGain;
  const activeNextMaxHP = (preview.currentMaxHP ?? 10) + activeHpGain;

  const handleConfirm = () => {
    dispatch({
      type: 'LEVEL_UP',
      payload: {
        hpChoice,
        targetLevel: preview.targetLevel,
        rolledHp: hpChoice === 'roll' && preview.levelsGained <= 1 && rolledValue != null ? rolledValue : undefined,
        rolledHps: hpChoice === 'roll' && preview.levelsGained > 1 ? rolledHps : undefined,
      },
    });
    if (onLevelUpConfirmed) {
      onLevelUpConfirmed();
    }
    onClose();
  };

  const levelOptions = Array.from(
    { length: Math.max(1, 20 - currentLevel) },
    (_, i) => currentLevel + 1 + i
  );

  return (
    <div
      className="modal-backdrop"
      style={{
        position: 'fixed',
        inset: 0,
        background: 'rgba(0, 0, 0, 0.75)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        zIndex: 1000,
        padding: '1rem',
      }}
      onClick={onClose}
    >
      <div
        className="modal-card"
        style={{
          background: '#1a1d2e',
          border: '1px solid rgba(255, 255, 255, 0.15)',
          borderRadius: '12px',
          width: '100%',
          maxWidth: '520px',
          padding: '1.75rem',
          boxShadow: '0 20px 40px rgba(0, 0, 0, 0.5)',
          color: '#ffffff',
        }}
        onClick={(e) => e.stopPropagation()}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1.25rem' }}>
          <h2 style={{ margin: 0, fontSize: '1.4rem', color: '#ffffff' }}>
            🆙 Level Up: Level {preview.currentLevel} → Level {preview.targetLevel}
          </h2>
          <button
            onClick={onClose}
            style={{
              background: 'none',
              border: 'none',
              color: '#a0a5c0',
              fontSize: '1.5rem',
              cursor: 'pointer',
              lineHeight: 1,
            }}
          >
            ✕
          </button>
        </div>

        <p style={{ margin: '0 0 1rem 0', color: '#a0a5c0', fontSize: '0.92rem' }}>
          Advance <strong>{state.identity?.characterName || state.characterName || 'your character'}</strong> to{' '}
          <strong>Level {preview.targetLevel}</strong>. All existing stats, items, spells, and custom notes are preserved as the current truth.
        </p>

        {currentLevel < 20 && (
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: '0.75rem',
              marginBottom: '1rem',
              padding: '0.75rem 1rem',
              background: 'rgba(255, 255, 255, 0.04)',
              border: '1px solid rgba(255, 255, 255, 0.1)',
              borderRadius: '10px',
            }}
          >
            <label htmlFor="level-up-target-level" style={{ fontSize: '0.9rem', fontWeight: 600, color: '#e2e8f0' }}>
              Target Level
            </label>
            <select
              id="level-up-target-level"
              className="select"
              value={preview.targetLevel}
              onChange={(e) => setTargetLevel(parseInt(e.target.value, 10) || maxNextLevel)}
              style={{ width: 'auto', minWidth: '150px' }}
            >
              {levelOptions.map((lvl) => (
                <option key={lvl} value={lvl}>
                  Level {lvl} (+{lvl - currentLevel} {lvl - currentLevel === 1 ? 'level' : 'levels'})
                </option>
              ))}
            </select>
          </div>
        )}

        <div
          style={{
            background: 'rgba(255, 255, 255, 0.04)',
            border: '1px solid rgba(255, 255, 255, 0.1)',
            borderRadius: '10px',
            padding: '1rem 1.25rem',
            marginBottom: '1.25rem',
          }}
        >
          <div style={{ fontWeight: 600, marginBottom: '0.75rem', fontSize: '0.95rem', color: '#93c5fd' }}>
            ❤️ Hit Points Advancement (Hit Die: d{preview.hd})
          </div>

          <div style={{ display: 'flex', gap: '0.75rem', marginBottom: '1rem' }}>
            <button
              type="button"
              className={`btn ${hpChoice === 'average' ? 'btn-primary' : 'btn-secondary'}`}
              style={{ flex: 1, fontSize: '0.88rem', padding: '0.5rem' }}
              onClick={() => setHpChoice('average')}
            >
              Average ({Math.ceil(preview.hd / 2)} {(() => {
                const modNum = typeof preview.vitMod === 'number'
                  ? preview.vitMod
                  : parseInt(String(preview.vitMod).replace(/^\+/, ''), 10) || 0;
                return `${modNum >= 0 ? '+' : '-'} ${Math.abs(modNum)}`;
              })()})
            </button>
            <button
              type="button"
              className={`btn ${hpChoice === 'roll' ? 'btn-primary' : 'btn-secondary'}`}
              style={{ flex: 1, fontSize: '0.88rem', padding: '0.5rem' }}
              onClick={() => setHpChoice('roll')}
            >
              🎲 Roll Hit Die
            </button>
          </div>

          {hpChoice === 'roll' && (
            <div
              style={{
                display: 'flex',
                flexDirection: 'column',
                gap: '0.65rem',
                marginBottom: '0.85rem',
                padding: '0.65rem',
                background: 'rgba(0, 0, 0, 0.25)',
                borderRadius: '8px',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: '1rem' }}>
                <button
                  type="button"
                  className="btn btn-accent"
                  onClick={handleRollDie}
                  style={{ fontSize: '0.85rem', padding: '0.4rem 0.8rem' }}
                >
                  🎲 {preview.levelsGained > 1 ? `Roll ${preview.levelsGained}×d${preview.hd}` : `Roll d${preview.hd}`}
                </button>
                {preview.levelsGained <= 1 ? (
                  <>
                    <div style={{ fontSize: '0.9rem', color: '#d1d5db' }}>
                      {rolledValue != null ? (
                        <span>
                          Rolled: <strong style={{ color: '#4ade80' }}>{rolledValue}</strong> on d{preview.hd}
                        </span>
                      ) : (
                        <span>Click to roll or enter value below:</span>
                      )}
                    </div>
                    <input
                      type="number"
                      min="1"
                      max={preview.hd}
                      value={rolledValue ?? ''}
                      onChange={(e) => setRolledValue(parseInt(e.target.value, 10) || null)}
                      placeholder="Roll"
                      style={{
                        width: '60px',
                        padding: '0.35rem',
                        borderRadius: '6px',
                        background: 'rgba(255, 255, 255, 0.1)',
                        border: '1px solid rgba(255, 255, 255, 0.2)',
                        color: '#fff',
                        textAlign: 'center',
                        marginLeft: 'auto',
                      }}
                    />
                  </>
                ) : (
                  <div style={{ fontSize: '0.85rem', color: '#d1d5db' }}>
                    Enter or roll die results for Levels {preview.currentLevel + 1}–{preview.targetLevel}:
                  </div>
                )}
              </div>
              {preview.levelsGained > 1 && (
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.5rem' }}>
                  {Array.from({ length: preview.levelsGained }, (_, i) => preview.currentLevel + 1 + i).map((lvl) => (
                    <label key={lvl} style={{ display: 'flex', alignItems: 'center', gap: '0.35rem', fontSize: '0.8rem', color: '#cbd5e1' }}>
                      <span>Lvl {lvl}:</span>
                      <input
                        type="number"
                        min="1"
                        max={preview.hd}
                        value={rolledHps[lvl] ?? ''}
                        onChange={(e) => {
                          const parsed = parseInt(e.target.value, 10);
                          setRolledHps((prev) => {
                            const next = { ...prev };
                            if (Number.isNaN(parsed) || parsed < 1) {
                              delete next[lvl];
                            } else {
                              next[lvl] = Math.min(preview.hd, parsed);
                            }
                            return next;
                          });
                        }}
                        placeholder="Avg"
                        style={{
                          width: '52px',
                          padding: '0.25rem',
                          borderRadius: '6px',
                          background: 'rgba(255, 255, 255, 0.1)',
                          border: '1px solid rgba(255, 255, 255, 0.2)',
                          color: '#fff',
                          textAlign: 'center',
                        }}
                      />
                    </label>
                  ))}
                </div>
              )}
            </div>
          )}

          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '0.92rem' }}>
            <span style={{ color: '#a0a5c0' }}>HP Delta:</span>
            <strong style={{ color: '#4ade80' }}>+{activeHpGain} HP</strong>
          </div>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '0.92rem', marginTop: '0.35rem' }}>
            <span style={{ color: '#a0a5c0' }}>New Max HP:</span>
            <strong style={{ color: '#ffffff' }}>
              {preview.currentMaxHP} → {activeNextMaxHP} Max HP
            </strong>
          </div>
        </div>

        <div
          style={{
            background: 'rgba(255, 255, 255, 0.04)',
            border: '1px solid rgba(255, 255, 255, 0.1)',
            borderRadius: '10px',
            padding: '1rem 1.25rem',
            marginBottom: '1.5rem',
          }}
        >
          <div style={{ fontWeight: 600, marginBottom: '0.5rem', fontSize: '0.95rem', color: '#facc15' }}>
            ✨ Level {preview.targetLevel} Advancements
          </div>
          <ul style={{ margin: 0, paddingLeft: '1.25rem', fontSize: '0.88rem', color: '#d1d5db', display: 'flex', flexDirection: 'column', gap: '0.35rem' }}>
            <li>
              Proficiency Bonus: <strong>+{preview.proficiencyBonus}</strong>
            </li>
            {preview.apGain > 0 ? (
              <li style={{ color: '#4ade80', fontWeight: 600 }}>
                Gain +{preview.apGain} Accomplishment Points!
              </li>
            ) : null}
            {preview.potentialGain > 0 ? (
              <li>
                Potential Limit: <strong>+{preview.potentialGain}</strong>
              </li>
            ) : null}
            <li>
              Skill Rank Cap: <strong>Rank {preview.maxSkillRank}</strong>
            </li>
            <li>
              {preview.levelsGained > 1
                ? `New Ability Origin selections unlocked for Levels ${preview.currentLevel + 1}–${preview.targetLevel}.`
                : `New Ability Origin selection unlocked for Level ${preview.targetLevel}.`}
            </li>
            {missingBeforeLevelUp.totalMissingSlots > 0 && (
              <li style={{ color: '#fbbf24' }}>
                Note: You still have {missingBeforeLevelUp.totalMissingSlots} unselected ability slot{missingBeforeLevelUp.totalMissingSlots === 1 ? '' : 's'} at Level{missingBeforeLevelUp.levelsWithMissing.length > 1 ? 's' : ''} {missingBeforeLevelUp.levelsWithMissing.join(', ')} — you can still fill them after confirming.
              </li>
            )}
          </ul>
        </div>

        <div
          className="level-up-lockout-warning"
          style={{
            background: 'rgba(239, 68, 68, 0.12)',
            border: '1px solid rgba(239, 68, 68, 0.35)',
            borderRadius: '10px',
            padding: '0.85rem 1.15rem',
            marginBottom: '1.5rem',
            fontSize: '0.86rem',
            lineHeight: 1.5,
            color: '#fca5a5',
          }}
        >
          <strong style={{ color: '#ef4444', display: 'flex', alignItems: 'center', gap: '0.4rem', marginBottom: '0.25rem' }}>
            ⚠️ Permanent Choice Lockout Warning
          </strong>
          Leveling up locks in your currently acquired skill ranks, spells, proficiencies, equipment, and previous Ability Origin choices. Frostmark rules do not allow resetting or replacing acquired abilities during standard adventure progression (though full adjustments remain available anytime via <strong>Edit Mode</strong>).
        </div>

        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.75rem' }}>
          <button type="button" className="btn btn-secondary" onClick={onClose} style={{ padding: '0.5rem 1rem' }}>
            Cancel
          </button>
          <button
            type="button"
            className="btn btn-primary"
            id="btn-confirm-level-up"
            onClick={handleConfirm}
            style={{ padding: '0.5rem 1.25rem', fontWeight: 600 }}
          >
            Confirm Level Up →
          </button>
        </div>
      </div>
    </div>
  );
};
