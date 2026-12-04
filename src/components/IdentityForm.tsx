import React, { useEffect } from 'react';
import { IdentityState, CampaignPowerLevel, DEFAULT_IDENTITY, Appearance } from '../types/Identity';
import { useCharacter } from '../contexts/CharacterContext';
import { detectMissedCreationChoices } from '../logic/characterCompletion';
import { RACES } from '../data/races';
import { BACKGROUNDS } from '../data/backgrounds';
import { ORIGINS } from '../data/origins';
import { MissedChoicesBanner } from './MissedChoicesBanner';

interface IdentityFormProps {
  initialState?: Partial<IdentityState>;
  onNavigate?: (step: number) => void;
}

const POWER_LEVEL_DESCRIPTIONS: Record<CampaignPowerLevel, string> = {
  Mundane: 'Mundane (20 AP pts, 14 Acc pts)',
  Heroic: 'Heroic – Default (25 AP pts, 16 Acc pts)',
  Champion: 'Champion (30 AP pts, 18 Acc pts)',
};

export default function IdentityForm({ initialState = {}, onNavigate }: IdentityFormProps) {
  const { state: characterState, dispatch, setEditMode } = useCharacter();
  const state = characterState.identity;
  const missedReport = state.level > 1
    ? detectMissedCreationChoices(characterState, RACES, BACKGROUNDS, ORIGINS)
    : null;

  useEffect(() => {
    if (Object.keys(initialState).length > 0) {
      dispatch({ type: 'SET_IDENTITY', payload: initialState });
    }
  }, [initialState, dispatch]);

  const handleInputChange = (field: keyof IdentityState) => (e: React.ChangeEvent<HTMLInputElement>) => {
    dispatch({ type: 'SET_IDENTITY', payload: { [field]: e.target.value } });
  };

  const handleSelectChange = (field: keyof IdentityState) => (e: React.ChangeEvent<HTMLSelectElement>) => {
    const val = e.target.value as CampaignPowerLevel;
    dispatch({ type: 'SET_IDENTITY', payload: { [field]: val } });
    if (field === 'campaignPowerLevel') {
      dispatch({ type: 'SET_CAMPAIGN_POWER_LEVEL', payload: val });
    }
  };

  const clampLevel = (value: number) => Math.max(1, Math.min(20, value));

  const handleNumberChange = (field: keyof IdentityState) => (e: React.ChangeEvent<HTMLInputElement>) => {
    const value = parseInt(e.target.value, 10) || 1;
    dispatch({ type: 'SET_IDENTITY', payload: { [field]: clampLevel(value) } });
  };

  const handleLevelStep = (delta: number) => {
    const current = state.level || 1;
    dispatch({ type: 'SET_IDENTITY', payload: { level: clampLevel(current + delta) } });
  };

  const handleAppearanceChange = (field: keyof Appearance) => (
    e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>
  ) => {
    dispatch({
      type: 'SET_IDENTITY',
      payload: {
        appearance: {
          ...state.appearance,
          [field]: e.target.value,
          ...(field === 'description' ? { notes: e.target.value } : {}),
        },
      },
    });
  };

  return (
    <div className="step-container">
      <div className="step-header">
        <h2 className="step-title">🎭 Identity</h2>
        <p className="step-desc">Give your character a name and set the campaign context.</p>
      </div>

      <div className="form-grid form-grid-2">
        <div className="form-group">
          <label htmlFor="char-name">Character Name</label>
          <input
            id="char-name"
            type="text"
            className="input"
            placeholder="Enter character name..."
            value={state.characterName}
            onChange={handleInputChange('characterName')}
          />
        </div>
        <div className="form-group">
          <label htmlFor="player-name">Player Name</label>
          <input
            id="player-name"
            type="text"
            className="input"
            placeholder="Enter player name..."
            value={state.playerName}
            onChange={handleInputChange('playerName')}
          />
        </div>
        <div className="form-group">
          <label htmlFor="power-level">Campaign Power Level</label>
          <select
            id="power-level"
            className="select"
            value={state.campaignPowerLevel}
            onChange={handleSelectChange('campaignPowerLevel')}
          >
            {(['Mundane', 'Heroic', 'Champion'] as CampaignPowerLevel[]).map(level => (
              <option key={level} value={level}>
                {POWER_LEVEL_DESCRIPTIONS[level]}
              </option>
            ))}
          </select>
        </div>
        <div className="form-group">
          <label htmlFor="char-level">Starting Level</label>
          <div className="number-input-wrapper">
            <input
              id="char-level"
              type="number"
              className="input input-xs"
              aria-label="Starting Level"
              min="1"
              max="20"
              value={state.level}
              onChange={handleNumberChange('level')}
            />
            <div className="number-stepper-arrows">
              <button
                type="button"
                className="number-stepper-btn"
                aria-label="Increase starting level"
                disabled={state.level >= 20}
                onClick={() => handleLevelStep(1)}
              >
                ▲
              </button>
              <button
                type="button"
                className="number-stepper-btn"
                aria-label="Decrease starting level"
                disabled={state.level <= 1}
                onClick={() => handleLevelStep(-1)}
              >
                ▼
              </button>
            </div>
          </div>
          <span style={{ fontSize: '0.78rem', color: '#a0a5c0', marginTop: '0.25rem', display: 'block' }}>
            Level 1 grants all creation tabs. Higher levels unlock level-by-level progression.
          </span>
        </div>
      </div>

      {missedReport && missedReport.hasMissedChoices && (
        <MissedChoicesBanner
          report={missedReport}
          onNavigate={onNavigate}
          onEnableEditMode={() => setEditMode(true)}
          title="⚠️ Higher-Level Character Setup: Missed Creation Choices"
        />
      )}

      <div className="section-divider">Personality & Backstory</div>
      <div className="form-group">
        <label htmlFor="personality-backstory">Personality & Backstory</label>
        <textarea
          id="personality-backstory"
          className="textarea"
          rows={6}
          placeholder="Describe your character's personality, goals, fears, and history..."
          value={state.personalityBackstory}
          onChange={handleInputChange('personalityBackstory')}
        />
      </div>

      <div className="section-divider">Appearance (Optional)</div>
      <div className="form-grid form-grid-3 form-grid-compact">
        <div className="form-group">
          <label htmlFor="app-age">Age</label>
          <input
            id="app-age"
            type="text"
            className="input input-sm"
            placeholder="e.g. 25"
            value={state.appearance?.age ?? ''}
            onChange={handleAppearanceChange('age')}
          />
        </div>
        <div className="form-group">
          <label htmlFor="app-height">Height</label>
          <input
            id="app-height"
            type="text"
            className="input input-sm"
            placeholder="e.g. 178 cm"
            value={state.appearance?.height ?? ''}
            onChange={handleAppearanceChange('height')}
          />
        </div>
        <div className="form-group">
          <label htmlFor="app-weight">Weight</label>
          <input
            id="app-weight"
            type="text"
            className="input input-sm"
            placeholder="e.g. 75 kg"
            value={state.appearance?.weight ?? ''}
            onChange={handleAppearanceChange('weight')}
          />
        </div>
      </div>

      <div className="form-group" style={{ marginTop: '1rem' }}>
        <label htmlFor="app-description">Appearance Details</label>
        <textarea
          id="app-description"
          className="textarea"
          rows={4}
          placeholder="Describe your character's physical appearance, features, clothing, style, distinct markings..."
          value={state.appearance?.description ?? state.appearance?.notes ?? ''}
          onChange={handleAppearanceChange('description')}
        />
      </div>
    </div>
  );
}
