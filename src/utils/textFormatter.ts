export type DieSize = 4 | 6 | 8 | 10 | 12 | 20 | 100;

export type InlineToken =
  | { type: 'text'; value: string }
  | { type: 'game-term'; value: string }
  | { type: 'dice-roll'; formula: string; sides: DieSize }
  | { type: 'advantage'; value: string }
  | { type: 'disadvantage'; value: string }
  | { type: 'saving-throw'; value: string }
  | { type: 'condition'; value: string }
  | { type: 'action-economy'; actionType: 'bonus' | 'reaction' | 'action' | 'free'; value: string }
  | { type: 'bold'; value: string };

export type FormattedBlock =
  | { type: 'paragraph'; tokens: InlineToken[] }
  | { type: 'list'; items: InlineToken[][] }
  | { type: 'subheading'; title: string; tokens: InlineToken[] }
  | { type: 'feature'; title: string; tokens: InlineToken[] }
  | { type: 'table'; headers: string[]; rows: string[][] };

/**
 * Strips legacy wiki tags, orphaned edit anchors, and decodes non-breaking spaces.
 */
export function cleanWikiArtifacts(text: string): string {
  if (!text) return '';
  return text
    .replace(/\[edit\]/gi, '')
    .replace(/\[\d+\]/g, '')
    .replace(/\[\]/g, '')
    .replace(/&nbsp;|&#160;/g, ' ')
    .replace(/[ \t]{2,}/g, ' ')
    .trim();
}

/**
 * Normalizes punctuation spacing where sentence-ending periods lack a following space.
 */
export function fixSentenceSpacing(text: string): string {
  if (!text) return '';
  return text.replace(/([a-z0-9]\.)([A-Z])/g, '$1 $2');
}

/**
 * Tokenizes plain text into typed inline elements (dice by size, conditions, saves, etc.).
 */
export function tokenizeInlineText(rawText: string): InlineToken[] {
  if (!rawText) return [];

  const text = fixSentenceSpacing(cleanWikiArtifacts(rawText));

  type MatchCandidate = {
    start: number;
    end: number;
    token: InlineToken;
  };

  const candidates: MatchCandidate[] = [];

  // 1. Bracketed Game Terminology: [Artistry]
  const bracketRegex = /\[([A-Za-z0-9 _\-']+)\]/g;
  let match: RegExpExecArray | null;
  while ((match = bracketRegex.exec(text)) !== null) {
    candidates.push({
      start: match.index,
      end: match.index + match[0].length,
      token: { type: 'game-term', value: match[1].trim() },
    });
  }

  // 2. Polyhedral Dice Notation: e.g. 1d4, 2d6+3, d20
  const diceRegex = /\b(?:(\d+)?d(4|6|8|10|12|20|100)(?:\s*[+-]\s*\d+)?)\b/gi;
  while ((match = diceRegex.exec(text)) !== null) {
    const sides = Number(match[2]) as DieSize;
    candidates.push({
      start: match.index,
      end: match.index + match[0].length,
      token: { type: 'dice-roll', formula: match[0], sides },
    });
  }

  // 3. Saving Throws: e.g. Dexterity saving throw, death saving throw
  const saveRegex = /\b((?:Brawn|Agility|Dexterity|Resolve|Composure|Presence|Manipulation|Man|death)\s+saving\s+throws?)\b/gi;
  while ((match = saveRegex.exec(text)) !== null) {
    candidates.push({
      start: match.index,
      end: match.index + match[0].length,
      token: { type: 'saving-throw', value: match[0] },
    });
  }

  // 4. Advantage and Disadvantage
  const advRegex = /\b(advantage|disadvantage)\b/gi;
  while ((match = advRegex.exec(text)) !== null) {
    const isAdv = match[0].toLowerCase() === 'advantage';
    candidates.push({
      start: match.index,
      end: match.index + match[0].length,
      token: isAdv
        ? { type: 'advantage', value: match[0] }
        : { type: 'disadvantage', value: match[0] },
    });
  }

  // 5. Action Economy (longer match first: bonus action before action)
  const actionRegex = /\b(bonus\s+action|reaction|free\s+action|action)\b/gi;
  while ((match = actionRegex.exec(text)) !== null) {
    const rawVal = match[0];
    const lower = rawVal.toLowerCase().replace(/\s+/g, ' ');
    let actionType: 'bonus' | 'reaction' | 'action' | 'free' = 'action';
    if (lower === 'bonus action') actionType = 'bonus';
    else if (lower === 'reaction') actionType = 'reaction';
    else if (lower === 'free action') actionType = 'free';

    candidates.push({
      start: match.index,
      end: match.index + match[0].length,
      token: { type: 'action-economy', actionType, value: rawVal },
    });
  }

  // 6. Standard Status Conditions
  const condRegex = /\b(blinded|charmed|deafened|frightened|grappled|incapacitated|invisible|paralyzed|petrified|poisoned|prone|restrained|stunned|unconscious|exhaustion)\b/gi;
  while ((match = condRegex.exec(text)) !== null) {
    candidates.push({
      start: match.index,
      end: match.index + match[0].length,
      token: { type: 'condition', value: match[0] },
    });
  }

  // 7. Markdown Bold Headers: **Feature**
  const boldRegex = /\*\*([^*]+)\*\*/g;
  while ((match = boldRegex.exec(text)) !== null) {
    candidates.push({
      start: match.index,
      end: match.index + match[0].length,
      token: { type: 'bold', value: match[1].trim() },
    });
  }

  // Sort candidates by position and prioritize longer matches on collision
  candidates.sort((a, b) => {
    if (a.start !== b.start) return a.start - b.start;
    return b.end - a.end;
  });

  const tokens: InlineToken[] = [];
  let cursor = 0;

  for (const cand of candidates) {
    if (cand.start < cursor) {
      continue;
    }
    if (cand.start > cursor) {
      tokens.push({
        type: 'text',
        value: text.slice(cursor, cand.start),
      });
    }
    tokens.push(cand.token);
    cursor = cand.end;
  }

  if (cursor < text.length) {
    tokens.push({
      type: 'text',
      value: text.slice(cursor),
    });
  }

  return tokens;
}

/**
 * Splits plain text into structured block descriptors (paragraphs, bullet lists, features, subheadings).
 */
export function parsePlainToBlocks(rawText: string): FormattedBlock[] {
  if (!rawText) return [];

  const text = fixSentenceSpacing(cleanWikiArtifacts(rawText));
  const blocks: FormattedBlock[] = [];

  // Check for "At Higher Levels" clause
  const higherLevelsMatch = text.match(/(.*?)\b(At\s+[Hh]igher\s+[Ll]evels:\s*)(.*)/s);
  if (higherLevelsMatch) {
    const mainBody = higherLevelsMatch[1].trim();
    const subheadTitle = higherLevelsMatch[2].replace(/:$/, '').trim();
    const subheadBody = higherLevelsMatch[3].trim();

    if (mainBody) {
      blocks.push(...parsePlainToBlocks(mainBody));
    }
    blocks.push({
      type: 'subheading',
      title: subheadTitle,
      tokens: tokenizeInlineText(subheadBody),
    });
    return blocks;
  }

  // Parse lines for bullet lists, feat features, and paragraphs
  const rawLines = text.split(/\r?\n/);
  let currentListItems: InlineToken[][] = [];
  let currentParagraphLines: string[] = [];
  let currentTableLines: string[] = [];

  const flushParagraph = () => {
    if (currentParagraphLines.length > 0) {
      blocks.push({
        type: 'paragraph',
        tokens: tokenizeInlineText(currentParagraphLines.join(' ')),
      });
      currentParagraphLines = [];
    }
  };

  const flushList = () => {
    if (currentListItems.length > 0) {
      blocks.push({
        type: 'list',
        items: [...currentListItems],
      });
      currentListItems = [];
    }
  };

  const flushTable = () => {
    if (currentTableLines.length >= 2) {
      const headerLine = currentTableLines[0];
      const dividerIdx = currentTableLines.findIndex(l => l.includes('---'));
      if (dividerIdx !== -1) {
        const parseRow = (rowLine: string) =>
          rowLine
            .replace(/^\|/, '')
            .replace(/\|$/, '')
            .split('|')
            .map(c => c.trim());

        const headers = parseRow(headerLine);
        const rows = currentTableLines
          .slice(dividerIdx + 1)
          .map(parseRow)
          .filter(r => r.some(c => c.length > 0));

        blocks.push({
          type: 'table',
          headers,
          rows,
        });
      }
      currentTableLines = [];
    } else if (currentTableLines.length > 0) {
      for (const line of currentTableLines) {
        blocks.push({
          type: 'paragraph',
          tokens: tokenizeInlineText(line),
        });
      }
      currentTableLines = [];
    }
  };

  // Recognizes bullets: ▪, •, *, ◘, -, or feat marker ❖
  const bulletPrefixRegex = /^[▪•*◘\-❖]\s*(.*)$/;
  const featureHeaderRegex = /^(?:❖\s*)?([A-Z][a-zA-Z\s]{1,25}):\s+(.*)$/;

  for (const line of rawLines) {
    const trimmed = line.trim();
    if (!trimmed) {
      flushParagraph();
      flushList();
      flushTable();
      continue;
    }

    if (trimmed.startsWith('|') && trimmed.endsWith('|')) {
      flushParagraph();
      flushList();
      currentTableLines.push(trimmed);
      continue;
    } else {
      flushTable();
    }

    // Check if line represents a feat sub-feature like "❖ Fast: Your speed increases..." or "Acting: You have..."
    const featHeaderMatch = trimmed.match(featureHeaderRegex);
    const isSpecialIntro = /^(options|choose one|at higher levels)$/i.test(featHeaderMatch ? featHeaderMatch[1] : '');

    if (featHeaderMatch && !isSpecialIntro) {
      flushParagraph();
      flushList();
      blocks.push({
        type: 'feature',
        title: featHeaderMatch[1].trim(),
        tokens: tokenizeInlineText(featHeaderMatch[2].trim()),
      });
      continue;
    }

    const bulletMatch = trimmed.match(bulletPrefixRegex);
    if (bulletMatch) {
      flushParagraph();
      currentListItems.push(tokenizeInlineText(bulletMatch[1]));
    } else {
      flushList();

      // Check inline feature headers within a single line (e.g. "Acting: ... Mimic: ...")
      const inlineFeatureRegex = /(?:^|\.\s+)([A-Z][a-zA-Z\s]{1,25}):\s+/g;
      const inlineMatches: { title: string; index: number; length: number }[] = [];
      let m: RegExpExecArray | null;

      while ((m = inlineFeatureRegex.exec(trimmed)) !== null) {
        if (/^(options|choose one|at higher levels)$/i.test(m[1])) continue;
        const fullMatch = m[0];
        const title = m[1];
        const offset = fullMatch.indexOf(title);
        inlineMatches.push({
          title,
          index: m.index + offset,
          length: fullMatch.length - offset,
        });
      }

      if (inlineMatches.length >= 2) {
        flushParagraph();
        const intro = trimmed.slice(0, inlineMatches[0].index).trim();
        if (intro) {
          blocks.push({
            type: 'paragraph',
            tokens: tokenizeInlineText(intro),
          });
        }

        for (let i = 0; i < inlineMatches.length; i++) {
          const current = inlineMatches[i];
          const start = current.index + current.length;
          const end = i + 1 < inlineMatches.length ? inlineMatches[i + 1].index : trimmed.length;
          blocks.push({
            type: 'feature',
            title: current.title,
            tokens: tokenizeInlineText(trimmed.slice(start, end).trim()),
          });
        }
      } else {
        currentParagraphLines.push(trimmed);
      }
    }
  }

  flushParagraph();
  flushList();
  flushTable();
  return blocks;
}

/**
 * Plain-text sanitizer for PDF form field population.
 */
export function formatPlainToPdfText(rawText: string): string {
  if (!rawText) return '';
  return cleanWikiArtifacts(rawText)
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/\[([A-Za-z0-9 _\-']+)\]/g, '$1')
    .replace(/^[▪◘*❖]\s*/gm, '• ')
    .trim();
}
