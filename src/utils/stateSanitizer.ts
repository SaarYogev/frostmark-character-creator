import { BACKGROUNDS } from '../data/backgrounds';
import { ORIGINS } from '../data/origins';
import { RACES } from '../data/races';
import {
  SKILLS,
  SAVE_PROFICIENCY_COSTS,
  WEAPON_PROFICIENCY_COSTS,
} from '../data/constants';
import {
  getTotalAccomplishmentPointsLimit,
  calculateSpentAccomplishmentPoints,
  computeSkillPointsSummary,
} from '../logic/state';
import { getSelectedFeats } from '../data/feats';

export function getSanitizedState(state: any) {
  return {
    ...state,
    background: state.background,
    level: state.identity?.level ?? state.level ?? 1,
    campaignPowerLevel: state.identity?.campaignPowerLevel ?? state.campaignPowerLevel ?? 'Heroic',
    levelSelections: state.ao?.levelSelections ?? state.levelSelections ?? {},
    primaryAO: state.ao?.primaryAO ?? state.primaryAO,
    customPrimaryAO: state.ao?.customPrimaryAO ?? state.customPrimaryAO,
    customAOs: state.ao?.customAOs ?? state.customAOs,
    customBackground: state.background?.customBackground ?? state.customBackground,
    armorProficiencies: state.proficiencies?.armorProficiencies ?? state.armorProficiencies ?? {},
    savingThrowsProficient: state.proficiencies?.savingThrowsProficient ?? state.savingThrowsProficient ?? {},
    weaponProficiencies: state.proficiencies?.weaponProficiencies ?? state.weaponProficiencies ?? {},
    lockedChoices: state.lockedChoices,
    accomplishmentPointsRemaining: state.accomplishmentPointsRemaining,
    skillRanks: (() => {
      const raw = state.skills?.skillRanks ?? state.skillRanks ?? {};
      const res = { ...raw };
      if (res['Subtlety'] != null && res['Subterfuge'] == null) {
        res['Subterfuge'] = res['Subtlety'];
        delete res['Subtlety'];
      }
      return res;
    })(),
    academicsEntries: state.skills?.academicsEntries ?? state.academicsEntries ?? [],
    artsCraftEntries: state.skills?.artsCraftEntries ?? state.artsCraftEntries ?? [],
  };
}

export function getGlobalAPSummary(state: any) {
  const sanitizedState = getSanitizedState(state);
  const lockedChoices = sanitizedState.lockedChoices;
  const hasLockedBaseline = Boolean(
    lockedChoices &&
    (lockedChoices.skillRanks ||
     lockedChoices.accomplishmentPointsRemaining !== undefined ||
     lockedChoices.savingThrowsProficient)
  );

  const currentAPLimit = getTotalAccomplishmentPointsLimit(sanitizedState) || 16;

  if (hasLockedBaseline && lockedChoices) {
    const lockedAPLimit = lockedChoices.accomplishmentPointsLimit ?? currentAPLimit;
    const deltaLimit = Math.max(0, currentAPLimit - lockedAPLimit);
    const lockedAPRemaining = lockedChoices.accomplishmentPointsRemaining ?? (typeof sanitizedState.accomplishmentPointsRemaining === 'number' ? sanitizedState.accomplishmentPointsRemaining : 0);

    const currentSkills = sanitizedState.skillRanks ?? {};
    const lockedSkills = lockedChoices.skillRanks ?? {};
    const currentAcademics: { name?: string; rank?: number }[] = Array.isArray(sanitizedState.academicsEntries)
      ? sanitizedState.academicsEntries
      : [];
    const lockedAcademics: { name?: string; rank?: number }[] = Array.isArray(lockedChoices.academicsEntries)
      ? lockedChoices.academicsEntries
      : [];
    const currentArts: { name?: string; rank?: number }[] = Array.isArray(sanitizedState.artsCraftEntries)
      ? sanitizedState.artsCraftEntries
      : [];
    const lockedArts: { name?: string; rank?: number }[] = Array.isArray(lockedChoices.artsCraftEntries)
      ? lockedChoices.artsCraftEntries
      : [];

    const toRankMap = (entries: { name?: string; rank?: number }[]) =>
      new Map(
        entries
          .filter((a) => typeof a?.name === 'string' && a.name.trim() !== '')
          .map((a) => [a.name!.toLowerCase(), a.rank ?? 1])
      );

    const currentAcadMap = toRankMap(currentAcademics);
    const currentArtsMap = toRankMap(currentArts);

    const hasSkillDecrease =
      SKILLS.some((s) => (currentSkills[s.name] ?? 0) < (lockedSkills[s.name] ?? 0)) ||
      lockedAcademics.some((la) => typeof la?.name === 'string' && (currentAcadMap.get(la.name.toLowerCase()) ?? 0) < (la.rank ?? 1)) ||
      lockedArts.some((la) => typeof la?.name === 'string' && (currentArtsMap.get(la.name.toLowerCase()) ?? 0) < (la.rank ?? 1));

    const currentSkillSummary = computeSkillPointsSummary(sanitizedState, BACKGROUNDS, ORIGINS, RACES);
    const buildLockedBaseline = (levelOverride: number) =>
      computeSkillPointsSummary(
        {
          ...sanitizedState,
          level: levelOverride,
          identity: {
            ...(sanitizedState.identity ?? {}),
            level: levelOverride,
          },
          skillRanks: lockedSkills,
          academicsEntries: lockedAcademics,
          artsCraftEntries: lockedArts,
          skills: {
            ...(sanitizedState.skills ?? {}),
            skillRanks: lockedSkills,
            academicsEntries: lockedAcademics,
            artsCraftEntries: lockedArts,
          },
        },
        BACKGROUNDS,
        ORIGINS,
        RACES
      );

    // Evaluate increases against the locked level so newly unlocked free skill pools cover new picks without refunding prior AP; evaluate decreases at the current level for the same reason.
    const lockedSkillSummary = buildLockedBaseline(
      hasSkillDecrease ? sanitizedState.level : (lockedChoices.level ?? sanitizedState.level)
    );
    const rawSkillDelta = currentSkillSummary.skillsSpent - lockedSkillSummary.skillsSpent;
    const deltaSkillsCost = hasSkillDecrease ? rawSkillDelta : Math.max(0, rawSkillDelta);

    // 2. Calculate delta saves cost
    let deltaSavesCost = 0;
    const currentSaves = sanitizedState.savingThrowsProficient ?? {};
    const lockedSaves = lockedChoices.savingThrowsProficient ?? {};
    for (const save in SAVE_PROFICIENCY_COSTS) {
      const cur = Boolean(currentSaves[save]);
      const lk = Boolean(lockedSaves[save]);
      if (cur && !lk) {
        deltaSavesCost += (SAVE_PROFICIENCY_COSTS[save] || 1);
      } else if (!cur && lk) {
        deltaSavesCost -= (SAVE_PROFICIENCY_COSTS[save] || 1);
      }
    }

    // 3. Calculate delta armor cost
    let deltaArmorCost = 0;
    const currentArmor = sanitizedState.armorProficiencies ?? {};
    const lockedArmor = lockedChoices.armorProficiencies ?? {};
    const selectedFeats = getSelectedFeats(sanitizedState);
    const featArmorProfs = new Set<string>();
    const featWeaponProfs = new Set<string>();
    for (const { feat } of selectedFeats) {
      feat.armor_proficiencies?.forEach((p: string) => featArmorProfs.add(p));
      feat.weapon_proficiencies?.forEach((w: string) => featWeaponProfs.add(w.toLowerCase()));
    }
    const calcArmorCost = (armor: Record<string, boolean>) => {
      let c = 0;
      if (armor.Heavy && !featArmorProfs.has('Heavy')) c += 3;
      else if (armor.Medium && !featArmorProfs.has('Medium')) c += 2;
      else if (armor.Light && !featArmorProfs.has('Light')) c += 1;
      if (armor.Shields && !featArmorProfs.has('Shields')) c += 1;
      return c;
    };
    deltaArmorCost = calcArmorCost(currentArmor) - calcArmorCost(lockedArmor);

    // 4. Calculate delta weapons cost
    let deltaWeaponsCost = 0;
    const currentWeapons: string[] = Array.isArray(sanitizedState.weaponProficiencies) ? sanitizedState.weaponProficiencies : [];
    const lockedWeapons: string[] = Array.isArray(lockedChoices.weaponProficiencies) ? lockedChoices.weaponProficiencies : [];
    const calcWeaponCost = (weaps: string[]) => {
      let c = 0;
      for (const group of weaps) {
        if (featWeaponProfs.has(group.toLowerCase())) continue;
        if (group === 'Handpicked 2 Weapons' || group === 'Handpicked2' || WEAPON_PROFICIENCY_COSTS.Groups1pt.includes(group)) {
          c += 1;
        } else if (WEAPON_PROFICIENCY_COSTS.Groups2pt.includes(group)) {
          c += 2;
        } else if (WEAPON_PROFICIENCY_COSTS.Groups3pt.includes(group)) {
          c += 3;
        }
      }
      return c;
    };
    deltaWeaponsCost = calcWeaponCost(currentWeapons) - calcWeaponCost(lockedWeapons);

    const deltaSpent = deltaSkillsCost + deltaSavesCost + deltaArmorCost + deltaWeaponsCost;
    const apRemaining = lockedAPRemaining + deltaLimit - deltaSpent;
    const totalSpent = currentAPLimit - apRemaining;

    return {
      apLimit: currentAPLimit,
      totalSpent,
      apRemaining,
      sanitizedState,
    };
  }

  const apLimit = state.importedMetadata?.accomplishmentPointsLimit ?? (currentAPLimit || 16);
  const apResult = calculateSpentAccomplishmentPoints(sanitizedState, BACKGROUNDS, ORIGINS);
  const totalSpent = (typeof apResult === 'number' ? apResult : apResult?.totalSpent) || 0;
  
  let apRemaining = apLimit - totalSpent;
  if (typeof state.importedMetadata?.accomplishmentPointsRemaining === 'number') {
    apRemaining = state.importedMetadata.accomplishmentPointsRemaining;
  } else if (typeof state.accomplishmentPointsRemaining === 'number') {
    apRemaining = state.accomplishmentPointsRemaining;
  }

  return {
    apLimit,
    totalSpent,
    apRemaining,
    sanitizedState,
  };
}
