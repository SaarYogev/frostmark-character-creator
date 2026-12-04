import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import '@testing-library/jest-dom';
import { CharacterProvider, useCharacter } from '../contexts/CharacterContext';
import AOSelector from '../components/AOSelector';
import { LevelUpModal } from '../components/LevelUpModal';
import { Layout } from '../components/Layout';
import IdentityForm from '../components/IdentityForm';
import FinishingTouches from '../components/FinishingTouches';
import { CharacterState } from '../types/Character';

describe('Level-up and character creation fixes', () => {
  describe('1. AOSelector Learn/Forget & lowest-level slot allocation', () => {
    it('shows Learned Abilities at the top, learns into lowest open lower-level slots for Level 4 characters, and requires Forget to remove', () => {
      const level4EmptyAOState: Partial<CharacterState> = {
        level: 4,
        identity: {
          characterName: 'Kael',
          playerName: '',
          campaignPowerLevel: 'Heroic',
          level: 4,
          personalityBackstory: '',
          appearance: {},
        },
      };

      const StateProbe: React.FC = () => {
        const { state } = useCharacter();
        return (
          <div data-testid="ao-state-probe">
            {JSON.stringify(state.ao?.levelSelections ?? {})}
          </div>
        );
      };

      const learnInspected = () => {
        fireEvent.click(document.querySelector('.ao-details-column .learn-ability-btn')!);
      };

      render(
        <CharacterProvider initialState={level4EmptyAOState}>
          <AOSelector />
          <StateProbe />
        </CharacterProvider>
      );

      fireEvent.click(document.querySelector('[data-pool-ao="Tactics"]')!);

      expect(screen.getByText(/Missing.*Origin Abilit/i)).toBeInTheDocument();
      expect(screen.getByText(/Learned Abilities/i)).toBeInTheDocument();

      const allLevelsBtn = screen.queryByRole('button', { name: /All \(1/i });
      if (allLevelsBtn) {
        fireEvent.click(allLevelsBtn);
      }

      // Inspecting & learning Level 3 Primary first uses Level 3 (lowest open >= 3), keeping Levels 1, 2, 4 open.
      const lvl3Primary = document.querySelector(
        '[data-ability-id="tactics-3-primary-martial-archetype-champion-improved-critical"][data-level="3"][data-slot="primary"]'
      )!;
      fireEvent.click(lvl3Primary);
      learnInspected();

      // Now learn Level 1 Primary & Secondary -> uses Level 1 (lowest open >= 1).
      fireEvent.click(
        document.querySelector('[data-ability-id="tactics-1-primary-action-surge"][data-level="1"][data-slot="primary"]')!
      );
      learnInspected();
      fireEvent.click(
        document.querySelector('[data-ability-id="tactics-1-secondary-second-wind"][data-level="1"][data-slot="secondary"]')!
      );
      learnInspected();

      // Learn Level 2 Primary & Secondary -> uses Level 2.
      fireEvent.click(
        document.querySelector('[data-ability-id="tactics-2-primary-fighting-style-archery-"][data-level="2"][data-slot="primary"]')!
      );
      learnInspected();
      fireEvent.click(
        document.querySelector('[data-ability-id="tactics-2-secondary-indomitable"][data-level="2"][data-slot="secondary"]')!
      );
      learnInspected();

      // Learn Level 3 Secondary -> uses Level 3 Secondary, and Level 4 Primary -> uses Level 4 Primary.
      fireEvent.click(
        document.querySelector('[data-ability-id="tactics-3-secondary-martial-archetype-spellblade-arcane-talent"][data-level="3"][data-slot="secondary"]')!
      );
      learnInspected();
      fireEvent.click(
        document.querySelector('[data-ability-id="tactics-4-primary-asi-or-feat"][data-level="4"][data-slot="primary"]')!
      );
      learnInspected();

      const selections = JSON.parse(screen.getByTestId('ao-state-probe').textContent || '{}');
      expect(selections[1]?.primaryAbility).toBe('tactics-1-primary-action-surge');
      expect(selections[1]?.secondaryAbility).toBe('tactics-1-secondary-second-wind');
      expect(selections[2]?.primaryAbility).toBe('tactics-2-primary-fighting-style-archery-');
      expect(selections[2]?.secondaryAbility).toBe('tactics-2-secondary-indomitable');
      expect(selections[3]?.primaryAbility).toBe('tactics-3-primary-martial-archetype-champion-improved-critical');
      expect(selections[3]?.secondaryAbility).toBe('tactics-3-secondary-martial-archetype-spellblade-arcane-talent');
      expect(selections[4]?.primaryAbility).toBe('tactics-4-primary-asi-or-feat');

      // Clicking another Level 4 Primary ability inspects it without removing ASI or Feat; Learn is disabled until forgotten.
      fireEvent.click(
        document.querySelector('[data-ability-id="tactics-2-primary-fighting-style-defense-"][data-level="2"][data-slot="primary"]')!
      );
      expect(document.querySelector('.ao-details-column .learn-ability-btn')).toBeDisabled();

      // Forget ASI or Feat from Learned Abilities at the top, then learn Defense into Level 4.
      fireEvent.click(screen.getByRole('button', { name: 'Forget ASI or Feat' }));
      learnInspected();

      const afterForgetSelections = JSON.parse(screen.getByTestId('ao-state-probe').textContent || '{}');
      expect(afterForgetSelections[4]?.primaryAbility).toBe('tactics-2-primary-fighting-style-defense-');
    });

    it('learns multiple abilities from the same level into lowest open slots without overwriting, and locks earlier levels', () => {
      const lockedL1L2State: Partial<CharacterState> = {
        level: 4,
        identity: {
          characterName: 'Drew',
          playerName: '',
          campaignPowerLevel: 'Heroic',
          level: 4,
          personalityBackstory: '',
          appearance: {},
        },
        ao: {
          selectedAOs: ['Tactics', 'Devotion'],
          primaryAO: 'Tactics',
          secondaryAO: 'Devotion',
          primaryAOHD: 10,
          primaryAOSpellcasting: 'Minor',
          customAOs: [],
          customPrimaryAO: { name: '', hd: 8, extraSkills: 0, spellcasting: 'Minor', desc: '' },
          customSecondaryAO: { name: '', hd: 8, extraSkills: 0, spellcasting: 'Minor', desc: '' },
          levelSelections: {
            1: {
              primaryAO: 'Tactics',
              secondaryAO: 'Tactics',
              primaryAbility: 'tactics-1-primary-action-surge',
              secondaryAbility: 'tactics-1-secondary-second-wind',
            },
            2: {
              primaryAO: 'Tactics',
              secondaryAO: 'Tactics',
              primaryAbility: 'tactics-2-primary-fighting-style-archery-',
              secondaryAbility: 'tactics-2-secondary-indomitable',
            },
            3: { primaryAO: 'Tactics', secondaryAO: '', primaryAbility: '', secondaryAbility: '' },
            4: { primaryAO: 'Tactics', secondaryAO: '', primaryAbility: '', secondaryAbility: '' },
          },
        },
        lockedChoices: {
          poolAOs: ['Tactics', 'Devotion'],
          levelSelections: {
            1: {
              primaryAO: 'Tactics',
              secondaryAO: 'Tactics',
              primaryAbility: 'tactics-1-primary-action-surge',
              secondaryAbility: 'tactics-1-secondary-second-wind',
            },
            2: {
              primaryAO: 'Tactics',
              secondaryAO: 'Tactics',
              primaryAbility: 'tactics-2-primary-fighting-style-archery-',
              secondaryAbility: 'tactics-2-secondary-indomitable',
            },
          },
        },
      };

      const StateProbe: React.FC = () => {
        const { state } = useCharacter();
        return (
          <div data-testid="ao-locked-probe">
            {JSON.stringify(state.ao?.levelSelections ?? {})}
          </div>
        );
      };

      render(
        <CharacterProvider initialState={lockedL1L2State}>
          <AOSelector />
          <StateProbe />
        </CharacterProvider>
      );

      // Locked earlier abilities cannot be forgotten from Learned Abilities
      expect(screen.getByRole('button', { name: 'Forget Fighting style (Archery)' })).toBeDisabled();

      // Learn two Devotion Level 1 Primary abilities -> skips locked Lvl 1-2 and fills Lvl 3 then Lvl 4!
      fireEvent.click(screen.getByRole('button', { name: 'Lvl 1' }));
      fireEvent.click(
        document.querySelector('[data-ability-id="devotion-1-primary-divine-domain-animation-lifegiver"][data-level="1"][data-slot="primary"]')!
      );
      fireEvent.click(document.querySelector('.ao-details-column .learn-ability-btn')!);

      fireEvent.click(
        document.querySelector('[data-ability-id="devotion-1-primary-divine-domain-ardor-distracting-flash"][data-level="1"][data-slot="primary"]')!
      );
      fireEvent.click(document.querySelector('.ao-details-column .learn-ability-btn')!);

      const selections = JSON.parse(screen.getByTestId('ao-locked-probe').textContent || '{}');
      expect(selections[2]?.primaryAbility).toBe('tactics-2-primary-fighting-style-archery-');
      expect(selections[3]?.primaryAbility).toBe('devotion-1-primary-divine-domain-animation-lifegiver');
      expect(selections[4]?.primaryAbility).toBe('devotion-1-primary-divine-domain-ardor-distracting-flash');
    });
  });

  describe('2. LevelUpModal multi-level advancement', () => {
    it('allows selecting a target level, previews cumulative HP delta for multiple levels, and advances to Level 4 in one go', () => {
      const level1TacticsState: Partial<CharacterState> = {
        level: 1,
        maxHP: 12,
        currentHP: 12,
        identity: {
          characterName: 'Aria',
          playerName: '',
          campaignPowerLevel: 'Heroic',
          level: 1,
          personalityBackstory: '',
          appearance: {},
        },
        baseCharacteristics: {
          Brawn: 14,
          Dexterity: 12,
          Vitality: 14, // +2 mod; Tactics d10 -> avg 5 + 2 = 7 HP per level
          Intelligence: 10,
          Cunning: 10,
          Resolve: 10,
          Presence: 10,
          Manipulation: 10,
          Composure: 10,
        },
        ao: {
          selectedAOs: ['Tactics'],
          primaryAO: 'Tactics',
          secondaryAO: '',
          primaryAOHD: 10,
          primaryAOSpellcasting: 'Minor',
          customAOs: [],
          customPrimaryAO: { name: '', hd: 8, extraSkills: 0, spellcasting: 'Minor', desc: '' },
          customSecondaryAO: { name: '', hd: 8, extraSkills: 0, spellcasting: 'Minor', desc: '' },
          levelSelections: {
            1: {
              primaryAO: 'Tactics',
              secondaryAO: '',
              primaryAbility: 'tactics-1-primary-action-surge',
              secondaryAbility: '',
            },
          },
        },
      };

      const onClose = vi.fn();
      const onConfirmed = vi.fn();

      const Probe: React.FC = () => {
        const { state } = useCharacter();
        return (
          <div>
            <span data-testid="probe-level">{state.identity?.level ?? state.level}</span>
            <span data-testid="probe-max-hp">{state.maxHP}</span>
          </div>
        );
      };

      render(
        <CharacterProvider initialState={level1TacticsState}>
          <LevelUpModal isOpen={true} onClose={onClose} onLevelUpConfirmed={onConfirmed} />
          <Probe />
        </CharacterProvider>
      );

      const targetLevelControl = screen.getByLabelText(/Target Level/i);
      expect(targetLevelControl).toBeInTheDocument();

      fireEvent.change(targetLevelControl, { target: { value: '4' } });

      // Preview updates to Level 4 (3 levels gained, +21 cumulative HP delta: 12 -> 33)
      expect(screen.getByRole('heading', { name: /Level 1\s*→\s*Level 4/i })).toBeInTheDocument();
      expect(screen.getByText(/\+21 HP/)).toBeInTheDocument();
      expect(screen.getByText(/12\s*→\s*33 Max HP/)).toBeInTheDocument();

      // Confirm multi-level advancement
      fireEvent.click(document.getElementById('btn-confirm-level-up')!);

      expect(screen.getByTestId('probe-level')).toHaveTextContent('4');
      expect(screen.getByTestId('probe-max-hp')).toHaveTextContent('33');
      expect(onConfirmed).toHaveBeenCalledTimes(1);
      expect(onClose).toHaveBeenCalledTimes(1);
    });

    it('falls back to average HP for a cleared per-level roll input instead of treating it as a 0 roll', () => {
      const level1TacticsState: Partial<CharacterState> = {
        level: 1,
        maxHP: 12,
        currentHP: 12,
        identity: {
          characterName: 'Aria',
          playerName: '',
          campaignPowerLevel: 'Heroic',
          level: 1,
          personalityBackstory: '',
          appearance: {},
        },
        baseCharacteristics: {
          Brawn: 14,
          Dexterity: 12,
          Vitality: 14,
          Intelligence: 10,
          Cunning: 10,
          Resolve: 10,
          Presence: 10,
          Manipulation: 10,
          Composure: 10,
        },
        ao: {
          selectedAOs: ['Tactics'],
          primaryAO: 'Tactics',
          secondaryAO: '',
          primaryAOHD: 10,
          primaryAOSpellcasting: 'Minor',
          customAOs: [],
          customPrimaryAO: { name: '', hd: 8, extraSkills: 0, spellcasting: 'Minor', desc: '' },
          customSecondaryAO: { name: '', hd: 8, extraSkills: 0, spellcasting: 'Minor', desc: '' },
          levelSelections: { 1: { primaryAO: 'Tactics', secondaryAO: '', primaryAbility: '', secondaryAbility: '' } },
        },
      };

      render(
        <CharacterProvider initialState={level1TacticsState}>
          <LevelUpModal isOpen={true} onClose={vi.fn()} />
        </CharacterProvider>
      );

      fireEvent.change(screen.getByLabelText(/Target Level/i), { target: { value: '3' } });
      fireEvent.click(screen.getByRole('button', { name: /Roll Hit Die/i }));

      const rollInputs = screen.getAllByPlaceholderText('Avg');
      fireEvent.change(rollInputs[0], { target: { value: '8' } });
      expect(screen.getByText(/\+17 HP/)).toBeInTheDocument();

      fireEvent.change(rollInputs[0], { target: { value: '' } });
      expect(screen.getByText(/\+14 HP/)).toBeInTheDocument();
    });
  });

  describe('3. Mobile Full Edit Mode button in Layout.tsx', () => {
    it('renders both desktop #btn-toggle-edit-mode and mobile #mobile-btn-toggle-edit-mode inside .main-content for Level 2+ characters', () => {
      const mockToggle = vi.fn();
      const level2State: Partial<CharacterState> = {
        level: 2,
        identity: {
          characterName: 'Bram',
          playerName: '',
          campaignPowerLevel: 'Heroic',
          level: 2,
          personalityBackstory: '',
          appearance: {},
        },
      };

      render(
        <CharacterProvider initialState={level2State}>
          <Layout
            currentStep={0}
            onNavigate={vi.fn()}
            showAllSteps={false}
            onToggleShowAllSteps={mockToggle}
          >
            <div>Content</div>
          </Layout>
        </CharacterProvider>
      );

      const desktopBtn = document.querySelector('#sidebar #btn-toggle-edit-mode');
      const mobileBtn = document.querySelector('.main-content #mobile-btn-toggle-edit-mode');

      expect(desktopBtn).toBeInTheDocument();
      expect(mobileBtn).toBeInTheDocument();

      fireEvent.click(mobileBtn!);
      expect(mockToggle).toHaveBeenCalledTimes(1);
    });

    it('does not render #mobile-btn-toggle-edit-mode at Level 1', () => {
      render(
        <CharacterProvider>
          <Layout
            currentStep={0}
            onNavigate={vi.fn()}
            showAllSteps={false}
            onToggleShowAllSteps={vi.fn()}
          >
            <div>Content</div>
          </Layout>
        </CharacterProvider>
      );

      expect(document.getElementById('mobile-btn-toggle-edit-mode')).not.toBeInTheDocument();
      expect(document.getElementById('btn-toggle-edit-mode')).not.toBeInTheDocument();
    });
  });

  describe('4. Missed creation choices surfacing (IdentityForm & FinishingTouches)', () => {
    const level4MissingChoicesState: Partial<CharacterState> = {
      level: 4,
      identity: {
        characterName: 'Vex',
        playerName: '',
        campaignPowerLevel: 'Heroic',
        level: 4,
        personalityBackstory: '',
        appearance: {},
      },
    };

    it('IdentityForm warns about missed creation choices at Level 4 and provides a button that enables editMode and navigates', () => {
      const mockNavigate = vi.fn();

      const EditModeProbe: React.FC = () => {
        const { editMode } = useCharacter();
        return <span data-testid="identity-edit-mode">{String(editMode)}</span>;
      };

      const { container } = render(
        <CharacterProvider initialState={level4MissingChoicesState}>
          <IdentityForm onNavigate={mockNavigate} />
          <EditModeProbe />
        </CharacterProvider>
      );

      const fixButton = screen.getByRole('button', { name: /Unlock.*Fix|Fix Missing/i });
      expect(fixButton).toBeInTheDocument();

      expect(container).toHaveTextContent(/Race/i);
      expect(container).toHaveTextContent(/Background/i);
      expect(container).toHaveTextContent(/Ability Scores/i);

      expect(screen.getByTestId('identity-edit-mode')).toHaveTextContent('false');
      fireEvent.click(fixButton);

      expect(screen.getByTestId('identity-edit-mode')).toHaveTextContent('true');
      expect(mockNavigate).toHaveBeenCalledTimes(1);
    });

    it('FinishingTouches warns about missed Race/Background/Origin Abilities at Level 4 with a fix action button', () => {
      const mockNavigate = vi.fn();

      const EditModeProbe: React.FC = () => {
        const { editMode } = useCharacter();
        return <span data-testid="finishing-edit-mode">{String(editMode)}</span>;
      };

      render(
        <CharacterProvider initialState={level4MissingChoicesState}>
          <FinishingTouches onNavigate={mockNavigate} />
          <EditModeProbe />
        </CharacterProvider>
      );

      const fixButton = screen.getByRole('button', { name: /Unlock.*Fix|Fix Missing/i });
      expect(fixButton).toBeInTheDocument();

      let warningContainer: HTMLElement | null = fixButton.parentElement;
      while (
        warningContainer &&
        warningContainer.parentElement &&
        !warningContainer.parentElement.classList.contains('step-container')
      ) {
        warningContainer = warningContainer.parentElement;
      }

      expect(warningContainer).not.toBeNull();
      expect(warningContainer!).toHaveTextContent(/Race/i);
      expect(warningContainer!).toHaveTextContent(/Background/i);
      expect(warningContainer!).toHaveTextContent(/Origin Abilit/i);

      fireEvent.click(fixButton);
      expect(screen.getByTestId('finishing-edit-mode')).toHaveTextContent('true');
      expect(mockNavigate).toHaveBeenCalledTimes(1);
    });
  });
});
