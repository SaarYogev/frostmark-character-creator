import { CHARACTERISTICS } from '../data/constants';
import { OriginData } from '../data/origins';
import {
  calculateSpentAbilityPoints,
  computeSkillPointsSummary,
  getAbilityPointLimit,
} from './state';
import { getAbilityCompletionSummary, MissingLevelAbilityInfo } from './levelUp';
import { getGlobalAPSummary } from '../utils/stateSanitizer';
import { CharacterState } from '../types/Character';
import { STEPS, StepId } from '../types/Steps';

export interface MissedChoiceItem {
  id: string;
  label: string;
  stepIndex: number;
  requiresEditMode: boolean;
}

export interface MissedCreationChoicesReport {
  hasMissedChoices: boolean;
  missingRace: boolean;
  missingSubrace: boolean;
  missingRacialChoices: boolean;
  missingBackground: boolean;
  missingAbilityScores: boolean;
  unspentAbilityPoints: number;
  missingOriginPool: boolean;
  missingAbilityLevels: number[];
  missingAbilityDetails: MissingLevelAbilityInfo[];
  unspentFreeSkillPoints: number;
  unspentAP: number;
  missingEquipment: boolean;
  items: MissedChoiceItem[];
}

function getStepIndex(stepId: StepId): number {
  const idx = STEPS.findIndex((s) => s.id === stepId);
  return idx >= 0 ? idx : 0;
}

function checkRaceCompletion(state: Partial<CharacterState> & Record<string, any>, racesData: any[]) {
  const raceName: string = (typeof state?.race === 'string' ? state.race : state?.race?.race) ?? '';
  const subraceName: string = (typeof state?.subrace === 'string' ? state.subrace : state?.race?.subrace) ?? '';
  const customRaceName = state?.race?.customRace?.name ?? state?.customRace?.name;
  const manualRaces = Boolean(state?.race?.manualRaces ?? state?.manualRaces);

  const missingRace = !raceName || (raceName === 'Custom' && !customRaceName);
  const raceObj = racesData.find((r) => r.name === raceName);
  const missingSubrace = Boolean(
    !missingRace &&
      !manualRaces &&
      raceObj &&
      Array.isArray(raceObj.subraces) &&
      raceObj.subraces.length > 0 &&
      !subraceName
  );

  const woodElfChoice = state?.race?.woodElfChoice ?? state?.woodElfChoice;
  const halfElfChoice1 = state?.race?.halfElfChoice1 ?? state?.halfElfChoice1;
  const halfElfChoice2 = state?.race?.halfElfChoice2 ?? state?.halfElfChoice2;
  const missingRacialChoices = Boolean(
    !missingRace &&
      !manualRaces &&
      ((raceName === 'Elf' && subraceName === 'Wood' && !woodElfChoice) ||
        (raceName === 'Half-elf' && (!halfElfChoice1 || !halfElfChoice2)))
  );

  return { raceName, missingRace, missingSubrace, missingRacialChoices };
}

function checkAbilityScoresCompletion(state: Partial<CharacterState> & Record<string, any>) {
  const manualAbilityScores = Boolean(state?.manualAbilityScores);
  const baseChars = (state?.baseCharacteristics ?? {}) as Record<string, number | undefined>;
  const spentAbilityPoints = calculateSpentAbilityPoints(state ?? {});
  const powerLevel = state?.campaignPowerLevel ?? state?.identity?.campaignPowerLevel ?? 'Heroic';
  const abilityPointLimit = getAbilityPointLimit(powerLevel);
  const unspentAbilityPoints = manualAbilityScores ? 0 : Math.max(0, abilityPointLimit - spentAbilityPoints);
  const allBaseTens = CHARACTERISTICS.every((c) => (baseChars[c.key] ?? 10) === 10);
  const missingAbilityScores = Boolean(
    !manualAbilityScores && !state?.isImported && (spentAbilityPoints === 0 || allBaseTens || unspentAbilityPoints > 0)
  );

  return { missingAbilityScores, unspentAbilityPoints };
}

function buildMissedChoiceItems(
  currentLevel: number,
  raceName: string,
  report: Omit<MissedCreationChoicesReport, 'hasMissedChoices' | 'items'>
): MissedChoiceItem[] {
  const items: MissedChoiceItem[] = [];
  const isHigherLevel = currentLevel > 1;

  if (report.missingRace || report.missingSubrace || report.missingRacialChoices) {
    const label = report.missingRace
      ? 'Race not selected'
      : report.missingSubrace
      ? `Subrace not selected for ${raceName}`
      : `Racial stat choice missing for ${raceName}`;
    items.push({ id: 'race', label, stepIndex: getStepIndex('race'), requiresEditMode: isHigherLevel });
  }

  if (report.missingBackground) {
    items.push({ id: 'background', label: 'Background not selected', stepIndex: getStepIndex('background'), requiresEditMode: isHigherLevel });
  }

  if (report.missingAbilityScores) {
    items.push({
      id: 'abilities',
      label: `Ability Scores unallocated (${report.unspentAbilityPoints} pts remaining)`,
      stepIndex: getStepIndex('abilities'),
      requiresEditMode: isHigherLevel,
    });
  }

  if (report.missingOriginPool || report.missingAbilityLevels.length > 0) {
    const label = report.missingOriginPool
      ? 'Origin Abilities pool not selected'
      : `Origin Abilities unselected for Level${report.missingAbilityLevels.length > 1 ? 's' : ''} ${report.missingAbilityLevels.join(', ')}`;
    items.push({ id: 'ability-origins', label, stepIndex: getStepIndex('ability-origins'), requiresEditMode: false });
  }

  if (report.unspentFreeSkillPoints > 0) {
    items.push({
      id: 'skills',
      label: `${report.unspentFreeSkillPoints} free skill point${report.unspentFreeSkillPoints === 1 ? '' : 's'} unspent`,
      stepIndex: getStepIndex('skills'),
      requiresEditMode: false,
    });
  }

  if (report.missingEquipment) {
    items.push({
      id: 'equipment',
      label: 'Starting equipment not selected',
      stepIndex: getStepIndex('equipment'),
      requiresEditMode: isHigherLevel,
    });
  }

  return items;
}

/**
 * Inspects character state for choices clearly missed during creation or leveling
 * without flagging adventure gains like extra gold or loot.
 */
export function detectMissedCreationChoices(
  state: Partial<CharacterState> & Record<string, any>,
  racesData: any[] = [],
  backgroundsData: any[] = [],
  originsData: OriginData[] = []
): MissedCreationChoicesReport {
  const currentLevel = state?.identity?.level ?? state?.level ?? 1;
  const raceCheck = checkRaceCompletion(state, racesData);

  const bgName = typeof state?.background === 'string' ? state.background : state?.background?.name;
  const customBgName = state?.customBackground?.name ?? (state?.background as any)?.customBackground?.name;
  const missingBackground = !bgName || (bgName === 'Custom' && !customBgName);

  const abilityCheck = checkAbilityScoresCompletion(state);
  const aoSummary = getAbilityCompletionSummary(state);

  const { apRemaining, sanitizedState } = getGlobalAPSummary(state);
  const skillSummary = computeSkillPointsSummary(sanitizedState, backgroundsData, originsData, racesData);
  const unspentFreeSkillPoints =
    typeof state?.importedMetadata?.freeSkillPointsRemaining === 'number'
      ? state.importedMetadata.freeSkillPointsRemaining
      : skillSummary.freeSkillPointsRemaining;

  const equipmentList = state?.equipment?.equipmentList ?? state?.equipmentList ?? [];
  const manualEquipment = Boolean(state?.equipment?.manualEquipment ?? state?.manualEquipment);
  const missingEquipment = Boolean(!manualEquipment && !state?.isImported && equipmentList.length === 0);

  const partialReport = {
    missingRace: raceCheck.missingRace,
    missingSubrace: raceCheck.missingSubrace,
    missingRacialChoices: raceCheck.missingRacialChoices,
    missingBackground,
    missingAbilityScores: abilityCheck.missingAbilityScores,
    unspentAbilityPoints: abilityCheck.unspentAbilityPoints,
    missingOriginPool: aoSummary.missingPool,
    missingAbilityLevels: aoSummary.levelsWithMissing,
    missingAbilityDetails: aoSummary.missingLevels,
    unspentFreeSkillPoints,
    unspentAP: Math.max(0, apRemaining),
    missingEquipment,
  };

  const items = buildMissedChoiceItems(currentLevel, raceCheck.raceName, partialReport);

  return {
    hasMissedChoices: items.length > 0,
    ...partialReport,
    items,
  };
}
