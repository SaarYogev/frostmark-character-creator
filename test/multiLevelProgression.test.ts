import { describe, it, expect } from 'vitest';
import {
  levelUp,
  computeLevelUpPreview,
  findLowestOpenSlotForAbility,
  findAbilityAssignment,
  getMissingAbilitySelections,
} from '../src/logic/levelUp';
import { detectMissedCreationChoices } from '../src/logic/characterCompletion';
import { getGlobalAPSummary } from '../src/utils/stateSanitizer';
import { getInitialState } from '../src/logic/state';
import { characterReducer, DEFAULT_CHARACTER, CharacterState } from '../src/types/Character';
import { ORIGINS } from '../src/data/origins';
import { BACKGROUNDS } from '../src/data/backgrounds';
import { RACES } from '../src/data/races';

function buildCharacterWithActions(actions: any[]): CharacterState {
  return actions.reduce(
    (acc, action) => characterReducer(acc, action),
    DEFAULT_CHARACTER
  );
}

describe('Multi-Level Progression, Ability Routing, Creation Completion, and Incremental Free Skill Pools', () => {
  describe('1. src/logic/levelUp.ts seams', () => {
    describe('computeLevelUpPreview with targetLevel', () => {
      it('computes cumulative HP gain across 3 levels (Level 1 -> Level 4) for Devotion with Vit 14', () => {
        const state = getInitialState();
        state.level = 1;
        state.identity = { characterName: 'Lyra', playerName: '', campaignPowerLevel: 'Heroic', level: 1, personalityBackstory: '', appearance: {} };
        state.primaryAO = 'Devotion';
        state.baseCharacteristics.Vitality = 14;
        (state as any).maxHP = 10;
        (state as any).currentHP = 10;

        /*
         * Devotion HD = 8 -> ceil(8/2) = 4, Vit 14 -> +2 mod => 6 HP/level.
         * From Level 1 to Level 4 = 3 levels => 3 * 6 = 18 total HP gain.
         * Preview Max HP = 10 + 18 = 28.
         * Crossing 1 -> 4 does not pass Level 5, so apGain = 0.
         */
        const preview = computeLevelUpPreview(state as any, ORIGINS, {
          racesData: RACES,
          targetLevel: 4,
        });

        expect(preview.targetLevel ?? preview.nextLevel).toBe(4);
        expect(preview.hpDelta ?? preview.hpGain ?? preview.averageHpGain).toBe(18);
        expect(preview.previewMaxHP ?? preview.nextMaxHP).toBe(28);
        expect(preview.apGain).toBe(0);
      });

      it('awards +2 AP when previewing a multi-level jump that crosses Level 5 (Level 3 -> Level 5)', () => {
        const state = getInitialState();
        state.level = 3;
        state.identity = { characterName: 'Lyra', playerName: '', campaignPowerLevel: 'Heroic', level: 3, personalityBackstory: '', appearance: {} };
        state.primaryAO = 'Devotion';
        state.baseCharacteristics.Vitality = 14;
        (state as any).maxHP = 22;
        (state as any).currentHP = 22;

        /*
         * Level 3 -> Level 5 = 2 levels => 2 * 6 = 12 HP gain (22 -> 34).
         * Crossing Level 5 awards +2 Accomplishment Points.
         */
        const preview = computeLevelUpPreview(state as any, ORIGINS, {
          racesData: RACES,
          targetLevel: 5,
        });

        expect(preview.targetLevel ?? preview.nextLevel).toBe(5);
        expect(preview.hpDelta ?? preview.hpGain ?? preview.averageHpGain).toBe(12);
        expect(preview.previewMaxHP ?? preview.nextMaxHP).toBe(34);
        expect(preview.apGain).toBe(2);
      });
    });

    describe('levelUp with targetLevel', () => {
      it('advances a Level 1 character to Level 4 in one go, adds 3 levels of HP, preserves Level 1 locked selection, and leaves Levels 2-4 open', () => {
        const state = buildCharacterWithActions([
          { type: 'SET_IDENTITY', payload: { characterName: 'Lyra', level: 1, campaignPowerLevel: 'Heroic' } },
          { type: 'SET_CHARACTERISTICS', payload: { Vitality: 14 } },
          {
            type: 'SET_AO',
            payload: {
              primaryAO: 'Devotion',
              selectedAOs: ['Devotion'],
              levelSelections: {
                1: {
                  primaryAO: 'Devotion',
                  secondaryAO: '',
                  primaryAbility: 'devotion-1-primary-divine-domain-animation-',
                  secondaryAbility: 'devotion-1-secondary-bonus-proficiency',
                },
              },
            },
          },
        ]);
        state.maxHP = 10;
        state.currentHP = 8;
        state.lockedChoices = {
          levelSelections: {
            1: {
              primaryAO: 'Devotion',
              secondaryAO: '',
              primaryAbility: 'devotion-1-primary-divine-domain-animation-',
              secondaryAbility: 'devotion-1-secondary-bonus-proficiency',
            },
          },
        };

        const nextState = levelUp(state, ORIGINS, {
          targetLevel: 4,
          hpChoice: 'average',
          racesData: RACES,
        });

        expect(nextState.level).toBe(4);
        expect(nextState.identity.level).toBe(4);
        expect(nextState.maxHP).toBe(28);
        expect(nextState.currentHP).toBe(26);

        // Level 1 locked selection is preserved
        expect(nextState.lockedChoices?.levelSelections?.[1]?.primaryAbility).toBe(
          'devotion-1-primary-divine-domain-animation-'
        );
        expect(nextState.lockedChoices?.levelSelections?.[1]?.secondaryAbility).toBe(
          'devotion-1-secondary-bonus-proficiency'
        );
        expect(nextState.ao.levelSelections[1].primaryAbility).toBe(
          'devotion-1-primary-divine-domain-animation-'
        );

        // Levels 2, 3, and 4 remain open (neither filled nor locked)
        for (const lvl of [2, 3, 4]) {
          expect(nextState.ao.levelSelections[lvl]?.primaryAbility || '').toBe('');
          expect(nextState.ao.levelSelections[lvl]?.secondaryAbility || '').toBe('');
          expect(nextState.lockedChoices?.levelSelections?.[lvl]?.primaryAbility).toBeFalsy();
          expect(nextState.lockedChoices?.levelSelections?.[lvl]?.secondaryAbility).toBeFalsy();
        }
      });
    });

    describe('findLowestOpenSlotForAbility & findAbilityAssignment', () => {
      it('picks the lowest open compatible slot >= ability.level and keeps higher slots open', () => {
        const state = buildCharacterWithActions([
          { type: 'SET_IDENTITY', payload: { level: 4 } },
          {
            type: 'SET_AO',
            payload: {
              primaryAO: 'Devotion',
              selectedAOs: ['Devotion'],
              levelSelections: {},
            },
          },
        ]);

        // Learning a Level 3 ability at Level 4 uses Level 3 (not Level 4), keeping Level 1, 2, 4 open.
        const lv3Target = findLowestOpenSlotForAbility(
          state,
          { id: 'devotion-3-primary-general-upgrade', level: 3, selection: 'Primary' }
        );
        expect(lv3Target).toEqual({ targetLevel: 3, targetSlot: 'primary' });

        // Learning a Level 1 Primary ability uses Level 1 first, then Level 2, then Level 4 (skipping filled Level 3).
        const lv1Target = findLowestOpenSlotForAbility(
          state,
          { id: 'devotion-1-primary-divine-domain-animation-', level: 1, selection: 'Primary' }
        );
        expect(lv1Target).toEqual({ targetLevel: 1, targetSlot: 'primary' });
      });

      it('allows learning multiple abilities from the same level into consecutive lowest open slots and skips locked slots', () => {
        const state = buildCharacterWithActions([
          { type: 'SET_IDENTITY', payload: { level: 4 } },
          {
            type: 'SET_AO',
            payload: {
              primaryAO: 'Devotion',
              selectedAOs: ['Devotion'],
              levelSelections: {
                1: {
                  primaryAO: 'Devotion',
                  secondaryAO: 'Devotion',
                  primaryAbility: 'devotion-1-primary-divine-domain-animation-',
                  secondaryAbility: 'devotion-1-secondary-bonus-proficiency',
                },
                2: {
                  primaryAO: 'Devotion',
                  secondaryAO: 'Devotion',
                  primaryAbility: 'devotion-2-primary-channel-divinity',
                  secondaryAbility: '',
                },
              },
            },
          },
        ]);
        state.lockedChoices = {
          levelSelections: {
            1: {
              primaryAO: 'Devotion',
              secondaryAO: 'Devotion',
              primaryAbility: 'devotion-1-primary-divine-domain-animation-',
              secondaryAbility: 'devotion-1-secondary-bonus-proficiency',
            },
            2: {
              primaryAO: 'Devotion',
              secondaryAO: '',
              primaryAbility: 'devotion-2-primary-channel-divinity',
              secondaryAbility: '',
            },
          },
        };

        // Another Level 1 Primary ability skips filled/locked Levels 1-2 and lands in Level 3.
        expect(
          findLowestOpenSlotForAbility(
            state,
            { id: 'devotion-1-primary-divine-domain-ardor-', level: 1, selection: 'Primary' }
          )
        ).toEqual({ targetLevel: 3, targetSlot: 'primary' });

        // Another Level 1 Secondary ability lands in open Level 2 Secondary.
        expect(
          findLowestOpenSlotForAbility(
            state,
            { id: 'devotion-1-secondary-divine-domain-might', level: 1, selection: 'Secondary' }
          )
        ).toEqual({ targetLevel: 2, targetSlot: 'secondary' });

        expect(findAbilityAssignment(state, 'devotion-2-primary-channel-divinity')).toEqual({
          level: 2,
          slot: 'primary',
        });
      });

      it('returns null when all compatible slots are full (never overwrites existing learned abilities)', () => {
        const fullSecondaryState = buildCharacterWithActions([
          { type: 'SET_IDENTITY', payload: { level: 4 } },
          {
            type: 'SET_AO',
            payload: {
              primaryAO: 'Devotion',
              selectedAOs: ['Devotion'],
              levelSelections: {
                1: { primaryAO: 'Devotion', secondaryAO: 'Devotion', primaryAbility: '', secondaryAbility: 's1' },
                2: { primaryAO: 'Devotion', secondaryAO: 'Devotion', primaryAbility: '', secondaryAbility: 's2' },
                3: { primaryAO: 'Devotion', secondaryAO: 'Devotion', primaryAbility: '', secondaryAbility: 's3' },
              },
            },
          },
        ]);

        // Secondary slots only exist at Levels 1-3, so a Level 4 character with 1-3 secondary filled has no open secondary slot.
        expect(
          findLowestOpenSlotForAbility(
            fullSecondaryState,
            { id: 'devotion-1-secondary-bonus-proficiency', level: 1, selection: 'Secondary' }
          )
        ).toBeNull();
      });
    });

    describe('getMissingAbilitySelections', () => {
      it('detects missing origin pool, missing primary (1..N) and secondary (1..min(3, N)), and returns 0 when all are filled', () => {
        // Level 4 with no origin pool and no selections
        const emptyLv4 = buildCharacterWithActions([
          { type: 'SET_IDENTITY', payload: { level: 4 } },
        ]);
        expect(getMissingAbilitySelections(emptyLv4)).toBeGreaterThan(0);

        // Level 4 with pool selected, but 0 abilities chosen -> missing 4 primary + 3 secondary = 7
        const poolOnlyLv4 = buildCharacterWithActions([
          { type: 'SET_IDENTITY', payload: { level: 4 } },
          { type: 'SET_AO', payload: { primaryAO: 'Devotion', selectedAOs: ['Devotion'] } },
        ]);
        expect(getMissingAbilitySelections(poolOnlyLv4)).toBe(7);

        // Partial: Levels 1-3 filled, Level 4 primary still missing -> 1
        const partialLv4 = buildCharacterWithActions([
          { type: 'SET_IDENTITY', payload: { level: 4 } },
          {
            type: 'SET_AO',
            payload: {
              primaryAO: 'Devotion',
              selectedAOs: ['Devotion'],
              levelSelections: {
                1: {
                  primaryAO: 'Devotion',
                  secondaryAO: '',
                  primaryAbility: 'devotion-1-primary-divine-domain-animation-',
                  secondaryAbility: 'devotion-1-secondary-bonus-proficiency',
                },
                2: {
                  primaryAO: 'Devotion',
                  secondaryAO: '',
                  primaryAbility: 'devotion-2-primary-channel-divinity',
                  secondaryAbility: 'devotion-2-secondary-general-upgrade',
                },
                3: {
                  primaryAO: 'Devotion',
                  secondaryAO: '',
                  primaryAbility: 'devotion-3-primary-general-upgrade',
                  secondaryAbility: 'devotion-3-secondary-general-upgrade',
                },
              },
            },
          },
        ]);
        expect(getMissingAbilitySelections(partialLv4)).toBe(1);

        // Complete: Levels 1-3 primary+secondary and Level 4 primary filled (no Level 4 secondary needed) -> 0
        const completeLv4 = buildCharacterWithActions([
          { type: 'SET_IDENTITY', payload: { level: 4 } },
          {
            type: 'SET_AO',
            payload: {
              primaryAO: 'Devotion',
              selectedAOs: ['Devotion'],
              levelSelections: {
                1: {
                  primaryAO: 'Devotion',
                  secondaryAO: '',
                  primaryAbility: 'devotion-1-primary-divine-domain-animation-',
                  secondaryAbility: 'devotion-1-secondary-bonus-proficiency',
                },
                2: {
                  primaryAO: 'Devotion',
                  secondaryAO: '',
                  primaryAbility: 'devotion-2-primary-channel-divinity',
                  secondaryAbility: 'devotion-2-secondary-general-upgrade',
                },
                3: {
                  primaryAO: 'Devotion',
                  secondaryAO: '',
                  primaryAbility: 'devotion-3-primary-general-upgrade',
                  secondaryAbility: 'devotion-3-secondary-general-upgrade',
                },
                4: {
                  primaryAO: 'Devotion',
                  secondaryAO: '',
                  primaryAbility: 'devotion-4-primary-ability-score-improvement-or-feat',
                  secondaryAbility: '',
                },
              },
            },
          },
        ]);
        expect(getMissingAbilitySelections(completeLv4)).toBe(0);
      });
    });
  });

  describe('2. src/logic/characterCompletion.ts seam (detectMissedCreationChoices)', () => {
    it('flags all missing creation choices and emits actionable items with stepIndex and requiresEditMode on an empty Level 4 character', () => {
      const emptyLv4 = buildCharacterWithActions([
        { type: 'SET_IDENTITY', payload: { characterName: 'Blank', level: 4, campaignPowerLevel: 'Heroic' } },
      ]);

      const report = detectMissedCreationChoices(emptyLv4, RACES, BACKGROUNDS, ORIGINS);

      expect(report.hasMissedChoices).toBe(true);
      expect(report.missingRace).toBe(true);
      expect(report.missingBackground).toBe(true);
      expect(report.missingAbilityScores).toBe(true);
      expect(report.missingOriginPool).toBe(true);
      expect(report.missingAbilityLevels).toEqual([1, 2, 3, 4]);
      expect(report.missingEquipment).toBe(true);

      const items = report.items ?? report.actionableItems ?? report.missedItems ?? [];
      expect(items.length).toBeGreaterThanOrEqual(5);

      const raceItem = items.find((i: any) => i.stepIndex === 1);
      expect(raceItem).toBeDefined();
      expect(raceItem.requiresEditMode).toBe(true);

      const bgItem = items.find((i: any) => i.stepIndex === 2);
      expect(bgItem).toBeDefined();
      expect(bgItem.requiresEditMode).toBe(true);

      const statsItem = items.find((i: any) => i.stepIndex === 3);
      expect(statsItem).toBeDefined();
      expect(statsItem.requiresEditMode).toBe(true);

      const aoItem = items.find((i: any) => i.stepIndex === 4);
      expect(aoItem).toBeDefined();
      expect(aoItem.requiresEditMode).toBe(false);

      const eqItem = items.find((i: any) => i.stepIndex === 9);
      expect(eqItem).toBeDefined();
      expect(eqItem.requiresEditMode).toBe(true);
    });

    it('reports hasMissedChoices = false on a fully created Level 4 character who gained 150gp adventure gold and extra items', () => {
      // 25 point-buy spent: Brawn 15 (5) + Dexterity 14 (4) + Vitality 14 (4) + Intelligence 12 (2) + Cunning 14 (4) + Resolve 12 (2) + Presence 12 (2) + Composure 12 (2) = 25
      const completeLv4 = buildCharacterWithActions([
        { type: 'SET_IDENTITY', payload: { characterName: 'Garrick', level: 4, campaignPowerLevel: 'Heroic' } },
        { type: 'SET_RACE', payload: { race: 'Human', subrace: '' } },
        { type: 'SET_BACKGROUND', payload: { name: 'Hunter', gold: 10, freeSkillPoints: 4, restrictSkills: ['Animal Handling', 'Arts & Craft', 'Athletics', 'Perception', 'Stealth', 'Survival'] } },
        {
          type: 'SET_CHARACTERISTICS',
          payload: {
            Brawn: 15,
            Dexterity: 14,
            Vitality: 14,
            Intelligence: 12,
            Cunning: 14,
            Resolve: 12,
            Presence: 12,
            Manipulation: 10,
            Composure: 12,
          },
        },
        {
          type: 'SET_AO',
          payload: {
            primaryAO: 'Tactics',
            selectedAOs: ['Tactics'],
            levelSelections: {
              1: {
                primaryAO: 'Tactics',
                secondaryAO: '',
                primaryAbility: 'tactics-1-primary-action-surge',
                secondaryAbility: 'tactics-1-secondary-second-wind',
              },
              2: {
                primaryAO: 'Tactics',
                secondaryAO: '',
                primaryAbility: 'tactics-2-primary-fighting-style-defense-',
                secondaryAbility: 'tactics-2-secondary-action-surge-2-',
              },
              3: {
                primaryAO: 'Tactics',
                secondaryAO: '',
                primaryAbility: 'tactics-3-primary-martial-archetype-champion-',
                secondaryAbility: 'tactics-3-secondary-extra-attack',
              },
              4: {
                primaryAO: 'Tactics',
                secondaryAO: '',
                primaryAbility: 'tactics-4-primary-asi-or-feat',
                secondaryAbility: '',
              },
            },
          },
        },
        {
          type: 'SET_SKILLS',
          payload: {
            skillRanks: {
              Athletics: 3, // 4 pts (uses Hunter bgFree = 4)
              Persuasion: 3, // 4 pts (uses Tactics aoFree = 4)
              Perception: 3, // 4 AP
              Stealth: 2, // 2 AP
            },
          },
        },
        {
          type: 'SET_PROFICIENCIES',
          payload: {
            savingThrowsProficient: {
              Brawn: true, // 1 AP
              Dexterity: true, // 2 AP
              Vitality: true, // 2 AP
              Resolve: true, // 2 AP
            },
            armorProficiencies: {
              Medium: true, // 2 AP
              Shields: true, // 1 AP
            },
            goldAmount: 150, // Adventure loot gold (Hunter starts with 10gp)
          },
        },
        {
          type: 'SET_EQUIPMENT',
          payload: {
            equipmentList: [
              { name: 'Longsword', isWeapon: true, quantity: 1 },
              { name: 'Scale Mail', isArmor: true, quantity: 1 },
              { name: 'Potion of Healing', quantity: 3 },
              { name: 'Silver Signet Ring', quantity: 1 },
            ],
          },
        },
      ]);

      const report = detectMissedCreationChoices(completeLv4, RACES, BACKGROUNDS, ORIGINS);

      expect(report.hasMissedChoices).toBe(false);
      expect(report.missingRace).toBe(false);
      expect(report.missingRacialChoices).toBe(false);
      expect(report.missingBackground).toBe(false);
      expect(report.missingAbilityScores).toBe(false);
      expect(report.missingOriginPool).toBe(false);
      expect(report.missingAbilityLevels).toEqual([]);
      expect(report.missingEquipment).toBe(false);
    });

    it('flags missingRacialChoices for Wood Elf without woodElfChoice and Half-Elf without halfElfChoice1/2', () => {
      const woodElfMissing = buildCharacterWithActions([
        { type: 'SET_IDENTITY', payload: { level: 4 } },
        { type: 'SET_RACE', payload: { race: 'Elf', subrace: 'Wood', woodElfChoice: '' } },
      ]);

      const woodElfReport = detectMissedCreationChoices(woodElfMissing, RACES, BACKGROUNDS, ORIGINS);
      expect(woodElfReport.missingRace).toBe(false);
      expect(woodElfReport.missingRacialChoices).toBe(true);
      expect(woodElfReport.hasMissedChoices).toBe(true);

      const halfElfMissing = buildCharacterWithActions([
        { type: 'SET_IDENTITY', payload: { level: 4 } },
        { type: 'SET_RACE', payload: { race: 'Half-elf', halfElfChoice1: 'Brawn', halfElfChoice2: '' } },
      ]);

      const halfElfReport = detectMissedCreationChoices(halfElfMissing, RACES, BACKGROUNDS, ORIGINS);
      expect(halfElfReport.missingRace).toBe(false);
      expect(halfElfReport.missingRacialChoices).toBe(true);
      expect(halfElfReport.hasMissedChoices).toBe(true);
    });
  });

  describe('3. src/utils/stateSanitizer.ts seam (getGlobalAPSummary with incremental free skill points)', () => {
    it('does not charge AP when a Level 1 Hunter (4 unused bgFree, 16 AP spent) levels to Level 2 and spends 2 points on Athletics', () => {
      const hunterBg = BACKGROUNDS.find((b) => b.name === 'Hunter')!;
      // Spend all 16 AP on saves (12 AP) + armor (4 AP), with 0 skill ranks (4 bgFree left unused)
      const lv1Hunter = buildCharacterWithActions([
        { type: 'SET_IDENTITY', payload: { characterName: 'Kael', level: 1, campaignPowerLevel: 'Heroic' } },
        { type: 'SET_BACKGROUND', payload: hunterBg },
        {
          type: 'SET_AO',
          payload: {
            primaryAO: 'Discipline',
            selectedAOs: ['Discipline'],
            levelSelections: {
              1: { primaryAO: 'Discipline', secondaryAO: '', primaryAbility: '', secondaryAbility: '' },
            },
          },
        },
        {
          type: 'SET_PROFICIENCIES',
          payload: {
            savingThrowsProficient: {
              Brawn: true,        // 1
              Dexterity: true,    // 2
              Vitality: true,     // 2
              Resolve: true,      // 2
              Composure: true,    // 2
              Intelligence: true, // 1
              Cunning: true,      // 1
              Presence: true,     // 1  => 12 AP
            },
            armorProficiencies: {
              Heavy: true,   // 3
              Shields: true, // 1 => 4 AP
            },
          },
        },
      ]);

      expect(getGlobalAPSummary(lv1Hunter).apRemaining).toBe(0);

      // Level up to Level 2: locks skillRanks = {} and accomplishmentPointsRemaining = 0
      const lv2Hunter = levelUp(lv1Hunter, ORIGINS, { hpChoice: 'average', racesData: RACES });
      expect(lv2Hunter.lockedChoices?.skillRanks).toEqual({});
      expect(lv2Hunter.lockedChoices?.accomplishmentPointsRemaining).toBe(0);

      // Spend 2 points on Athletics (Rank 2, allowed by Hunter background) at Level 2
      const lv2WithAthletics = characterReducer(lv2Hunter, {
        type: 'SET_SKILLS',
        payload: {
          skillRanks: { Athletics: 2 },
        },
      });

      const summary = getGlobalAPSummary(lv2WithAthletics);
      expect(summary.apLimit).toBe(16);
      expect(summary.apRemaining).toBe(0);
    });

    it('uses the +2 AO free skill points gained at Level 5 for Tactics instead of charging AP', () => {
      const hunterBg = BACKGROUNDS.find((b) => b.name === 'Hunter')!;
      // Level 4 Tactics (aoFree = 4) + Hunter (bgFree = 4)
      // Athletics: 3 uses bgFree = 4; Persuasion: 3 uses aoFree = 4; Saves (12) + Heavy/Shields (4) = 16 AP
      const lv4Tactics = buildCharacterWithActions([
        { type: 'SET_IDENTITY', payload: { characterName: 'Vance', level: 4, campaignPowerLevel: 'Heroic' } },
        { type: 'SET_BACKGROUND', payload: hunterBg },
        {
          type: 'SET_AO',
          payload: {
            primaryAO: 'Tactics',
            selectedAOs: ['Tactics'],
            levelSelections: {
              1: { primaryAO: 'Tactics', secondaryAO: '', primaryAbility: 'tactics-1-primary-action-surge', secondaryAbility: 'tactics-1-secondary-second-wind' },
              2: { primaryAO: 'Tactics', secondaryAO: '', primaryAbility: 'tactics-2-primary-fighting-style-defense-', secondaryAbility: 'tactics-2-secondary-action-surge-2-' },
              3: { primaryAO: 'Tactics', secondaryAO: '', primaryAbility: 'tactics-3-primary-martial-archetype-champion-', secondaryAbility: 'tactics-3-secondary-extra-attack' },
              4: { primaryAO: 'Tactics', secondaryAO: '', primaryAbility: 'tactics-4-primary-asi-or-feat', secondaryAbility: '' },
            },
          },
        },
        {
          type: 'SET_SKILLS',
          payload: {
            skillRanks: {
              Athletics: 3,  // 4 pts (Hunter bgFree = 4)
              Persuasion: 3, // 4 pts (Tactics aoFree = 4)
            },
          },
        },
        {
          type: 'SET_PROFICIENCIES',
          payload: {
            savingThrowsProficient: {
              Brawn: true,
              Dexterity: true,
              Vitality: true,
              Resolve: true,
              Composure: true,
              Intelligence: true,
              Cunning: true,
              Presence: true,
            },
            armorProficiencies: {
              Heavy: true,
              Shields: true,
            },
          },
        },
      ]);

      expect(getGlobalAPSummary(lv4Tactics).apRemaining).toBe(0);

      // Level up to Level 5: gains +2 AP (apLimit = 18, apRemaining = 2) and +2 AO free skill points (aoFree = 6)
      const lv5Tactics = levelUp(lv4Tactics, ORIGINS, { hpChoice: 'average', racesData: RACES });
      expect(lv5Tactics.identity.level).toBe(5);
      expect(getGlobalAPSummary(lv5Tactics).apRemaining).toBe(2);

      // Spend 2 more skill points at Level 5 (Empathy rank 2 costs 2 skill points)
      const lv5AfterSkill = characterReducer(lv5Tactics, {
        type: 'SET_SKILLS',
        payload: {
          skillRanks: {
            ...lv5Tactics.skills.skillRanks,
            Empathy: 2,
          },
        },
      });

      const summary = getGlobalAPSummary(lv5AfterSkill);
      expect(summary.apLimit).toBe(18);
      expect(summary.apRemaining).toBe(2);
    });
  });
});
