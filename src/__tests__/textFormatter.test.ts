import { describe, it, expect } from 'vitest';
import {
  cleanWikiArtifacts,
  fixSentenceSpacing,
  tokenizeInlineText,
  parsePlainToBlocks,
  formatPlainToPdfText,
  type InlineToken,
  type FormattedBlock,
} from '../utils/textFormatter';

describe('textFormatter: cleanWikiArtifacts', () => {
  it('strips empty brackets and edit tags left from wiki scrapes', () => {
    const input = 'Spell ends.[] At higher levels: Increases with 1d6.[]';
    expect(cleanWikiArtifacts(input)).toBe('Spell ends. At higher levels: Increases with 1d6.');
  });

  it('strips [edit] and orphaned numeric citations', () => {
    const input = 'Feature description[edit] and reference[12].';
    expect(cleanWikiArtifacts(input)).toBe('Feature description and reference.');
  });

  it('normalizes HTML entities such as &nbsp; and &#160;', () => {
    const input = 'Range:&nbsp;12&nbsp;m&#160;radius';
    expect(cleanWikiArtifacts(input)).toBe('Range: 12 m radius');
  });
});

describe('textFormatter: fixSentenceSpacing', () => {
  it('inserts space after sentence-ending period followed directly by uppercase letter', () => {
    const input = 'That creature gains one Inspiration die, a d6.Once within the next 10 minutes, the creature can roll.';
    expect(fixSentenceSpacing(input)).toBe('That creature gains one Inspiration die, a d6. Once within the next 10 minutes, the creature can roll.');
  });

  it('preserves existing spaces and numbers in decimals', () => {
    const input = 'A radius of 1.5 m is standard. Another sentence follows.';
    expect(fixSentenceSpacing(input)).toBe('A radius of 1.5 m is standard. Another sentence follows.');
  });
});

describe('textFormatter: tokenizeInlineText', () => {
  it('tokenizes bracketed game terminology as game-term', () => {
    const tokens = tokenizeInlineText('Levels in [Artistry] provide advantages in [Devotion].');
    const terms = tokens.filter(t => t.type === 'game-term');
    expect(terms).toHaveLength(2);
    expect(terms[0]).toEqual({ type: 'game-term', value: 'Artistry' });
    expect(terms[1]).toEqual({ type: 'game-term', value: 'Devotion' });
  });

  it('tokenizes polyhedral dice notation with exact die size', () => {
    const input = 'Rolls include 1d4, 2d6+3, 1d8, d10, d12, 1d20, and d100.';
    const tokens = tokenizeInlineText(input);
    const diceTokens = tokens.filter(t => t.type === 'dice-roll');

    expect(diceTokens).toHaveLength(7);
    expect(diceTokens[0]).toEqual({ type: 'dice-roll', formula: '1d4', sides: 4 });
    expect(diceTokens[1]).toEqual({ type: 'dice-roll', formula: '2d6+3', sides: 6 });
    expect(diceTokens[2]).toEqual({ type: 'dice-roll', formula: '1d8', sides: 8 });
    expect(diceTokens[3]).toEqual({ type: 'dice-roll', formula: 'd10', sides: 10 });
    expect(diceTokens[4]).toEqual({ type: 'dice-roll', formula: 'd12', sides: 12 });
    expect(diceTokens[5]).toEqual({ type: 'dice-roll', formula: '1d20', sides: 20 });
    expect(diceTokens[6]).toEqual({ type: 'dice-roll', formula: 'd100', sides: 100 });
  });

  it('tokenizes advantage and disadvantage with appropriate types', () => {
    const input = 'You roll with advantage, but the target has disadvantage on checks.';
    const tokens = tokenizeInlineText(input);
    const advTokens = tokens.filter(t => t.type === 'advantage');
    const disadvTokens = tokens.filter(t => t.type === 'disadvantage');

    expect(advTokens).toHaveLength(1);
    expect(advTokens[0]).toEqual({ type: 'advantage', value: 'advantage' });
    expect(disadvTokens).toHaveLength(1);
    expect(disadvTokens[0]).toEqual({ type: 'disadvantage', value: 'disadvantage' });
  });

  it('tokenizes saving throws with attribute and defense type', () => {
    const input = 'Must make a Dexterity saving throw or death saving throw.';
    const tokens = tokenizeInlineText(input);
    const saveTokens = tokens.filter(t => t.type === 'saving-throw');

    expect(saveTokens).toHaveLength(2);
    expect(saveTokens[0]).toEqual({ type: 'saving-throw', value: 'Dexterity saving throw' });
    expect(saveTokens[1]).toEqual({ type: 'saving-throw', value: 'death saving throw' });
  });

  it('tokenizes standard status conditions', () => {
    const input = 'Target becomes charmed, incapacitated, or frightened until your next turn.';
    const tokens = tokenizeInlineText(input);
    const condTokens = tokens.filter(t => t.type === 'condition');

    expect(condTokens).toHaveLength(3);
    expect(condTokens.map(c => c.value)).toEqual(['charmed', 'incapacitated', 'frightened']);
  });

  it('tokenizes action economy terms with prioritized match', () => {
    const input = 'You can spend a bonus action or a reaction on your turn to perform an action.';
    const tokens = tokenizeInlineText(input);
    const actionTokens = tokens.filter(t => t.type === 'action-economy');

    expect(actionTokens).toHaveLength(3);
    expect(actionTokens[0]).toEqual({ type: 'action-economy', actionType: 'bonus', value: 'bonus action' });
    expect(actionTokens[1]).toEqual({ type: 'action-economy', actionType: 'reaction', value: 'reaction' });
    expect(actionTokens[2]).toEqual({ type: 'action-economy', actionType: 'action', value: 'action' });
  });

  it('tokenizes markdown bold headers like **Ballet of Blades**', () => {
    const input = 'Feature: **Ballet of Blades** provides extra mobility.';
    const tokens = tokenizeInlineText(input);
    const boldTokens = tokens.filter(t => t.type === 'bold');

    expect(boldTokens).toHaveLength(1);
    expect(boldTokens[0]).toEqual({ type: 'bold', value: 'Ballet of Blades' });
  });
});

describe('textFormatter: parsePlainToBlocks', () => {
  it('parses bullet list items into a ListBlock', () => {
    const input = `Choose one of the following:
▪ First option with 1d6 damage.
▪ Second option granting advantage.`;

    const blocks = parsePlainToBlocks(input);
    expect(blocks).toHaveLength(2);
    expect(blocks[0].type).toBe('paragraph');
    expect(blocks[1].type).toBe('list');
    if (blocks[1].type === 'list') {
      expect(blocks[1].items).toHaveLength(2);
    }
  });

  it('separates At Higher Levels clauses into SubheadingBlock', () => {
    const input = `Deals 2d8 damage on a hit. At higher levels: The damage increases by 1d8 for each spell slot above 2nd.`;
    const blocks = parsePlainToBlocks(input);
    expect(blocks.some(b => b.type === 'subheading' && b.title.toLowerCase().includes('at higher levels'))).toBe(true);
  });

  it('segments feat sub-features into distinct blocks with titles', () => {
    const input = `You are a versatile performer. Acting: You have advantage on deception checks. Mimic: You can imitate speech.`;
    const blocks = parsePlainToBlocks(input);
    expect(blocks.length).toBeGreaterThan(1);
    expect(blocks.some(b => b.type === 'feature' && b.title === 'Acting')).toBe(true);
    expect(blocks.some(b => b.type === 'feature' && b.title === 'Mimic')).toBe(true);
  });

  it('parses markdown table into TableBlock', () => {
    const input = `Table summary:
| Level | Bonus | Features |
| --- | --- | --- |
| 1st | +2 | Inspiration |
| 2nd | +2 | Jack of All Trades |`;

    const blocks = parsePlainToBlocks(input);
    const tableBlock = blocks.find(b => b.type === 'table');
    expect(tableBlock).toBeDefined();
    if (tableBlock && tableBlock.type === 'table') {
      expect(tableBlock.headers).toEqual(['Level', 'Bonus', 'Features']);
      expect(tableBlock.rows).toHaveLength(2);
      expect(tableBlock.rows[0]).toEqual(['1st', '+2', 'Inspiration']);
    }
  });

  it('merges wrapped lines into a single coherent paragraph while preserving blank line breaks', () => {
    const input = `You learn three Weapon Techniques of
your choice from below. You can apply one of your Weapon Techniques to an
attack action you make.

After you complete a long rest you regain all spent dice.`;

    const blocks = parsePlainToBlocks(input);
    expect(blocks).toHaveLength(2);
    expect(blocks[0].type).toBe('paragraph');
    expect(blocks[1].type).toBe('paragraph');

    const firstParaText = blocks[0].tokens.map(t => t.value).join('');
    expect(firstParaText).toBe(
      'You learn three Weapon Techniques of your choice from below. You can apply one of your Weapon Techniques to an attack action you make.'
    );
  });
});

describe('textFormatter: formatPlainToPdfText', () => {
  it('cleans brackets from terms and removes bold markdown for PDF form fields', () => {
    const input = '**Feature:** Gained through [Tactics].[] At higher levels: Roll 1d6.';
    const result = formatPlainToPdfText(input);
    expect(result).not.toContain('**');
    expect(result).not.toContain('[');
    expect(result).not.toContain(']');
    expect(result).toContain('Tactics');
    expect(result).toContain('Feature: Gained through Tactics.');
  });
});
