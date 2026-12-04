import React from 'react';
import {
  parsePlainToBlocks,
  type InlineToken,
  type FormattedBlock,
} from '../utils/textFormatter';
import { DieIcon } from './DieIcon';

export interface FormattedTextProps {
  text?: string | null;
  className?: string;
  style?: React.CSSProperties;
}

function renderToken(token: InlineToken, index: number): React.ReactNode {
  switch (token.type) {
    case 'text':
      return <React.Fragment key={index}>{token.value}</React.Fragment>;
    case 'game-term':
      return (
        <em key={index} className="game-term">
          {token.value}
        </em>
      );
    case 'dice-roll':
      return (
        <span
          key={index}
          className={`dice-roll dice-d${token.sides}`}
          title={`${token.sides}-sided die roll`}
        >
          <DieIcon sides={token.sides} />
          <span>{token.formula}</span>
        </span>
      );
    case 'advantage':
      return (
        <span key={index} className="ttrpg-badge ttrpg-advantage">
          <svg className="badge-icon icon-advantage" viewBox="0 0 12 12" width="10" height="10" aria-hidden="true">
            <polygon points="6,2 10,9 2,9" fill="currentColor" />
          </svg>
          <span>{token.value}</span>
        </span>
      );
    case 'disadvantage':
      return (
        <span key={index} className="ttrpg-badge ttrpg-disadvantage">
          <svg className="badge-icon icon-disadvantage" viewBox="0 0 12 12" width="10" height="10" aria-hidden="true">
            <polygon points="6,10 10,3 2,3" fill="currentColor" />
          </svg>
          <span>{token.value}</span>
        </span>
      );
    case 'saving-throw':
      return (
        <span key={index} className="saving-throw">
          <svg className="save-icon" viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
            <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
          </svg>
          <span>{token.value}</span>
        </span>
      );
    case 'condition':
      return (
        <span key={index} className="condition-term" title={`Condition: ${token.value}`}>
          {token.value}
        </span>
      );
    case 'action-economy': {
      let icon: string | null = null;
      if (token.actionType === 'bonus') icon = '⚡';
      else if (token.actionType === 'reaction') icon = '↩';

      return (
        <span key={index} className={`action-pill action-${token.actionType}`}>
          {icon && (
            <span className="action-icon" aria-hidden="true">
              {icon}
            </span>
          )}
          <span>{token.value}</span>
        </span>
      );
    }
    case 'bold':
      return <strong key={index}>{token.value}</strong>;
    default:
      return null;
  }
}

function renderTokens(tokens: InlineToken[]): React.ReactNode {
  return tokens.map((token, index) => renderToken(token, index));
}

function renderBlock(block: FormattedBlock, index: number): React.ReactNode {
  switch (block.type) {
    case 'paragraph':
      return <p key={index}>{renderTokens(block.tokens)}</p>;
    case 'list':
      return (
        <ul key={index}>
          {block.items.map((itemTokens, itemIdx) => (
            <li key={itemIdx}>{renderTokens(itemTokens)}</li>
          ))}
        </ul>
      );
    case 'subheading':
      return (
        <div key={index} className="formatted-subheading">
          <strong>{block.title}:</strong> {renderTokens(block.tokens)}
        </div>
      );
    case 'feature':
      return (
        <div key={index} className="formatted-feature">
          <strong>{block.title}:</strong> {renderTokens(block.tokens)}
        </div>
      );
    case 'table':
      return (
        <table key={index} className="formatted-table">
          {block.headers.length > 0 && (
            <thead>
              <tr>
                {block.headers.map((h, hIdx) => (
                  <th key={hIdx}>{h}</th>
                ))}
              </tr>
            </thead>
          )}
          <tbody>
            {block.rows.map((row, rIdx) => (
              <tr key={rIdx}>
                {row.map((cell, cIdx) => (
                  <td key={cIdx}>{cell}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      );
    default:
      return null;
  }
}

export const FormattedText: React.FC<FormattedTextProps> = ({
  text,
  className = '',
  style,
}) => {
  if (!text) return null;

  const blocks = parsePlainToBlocks(text);

  return (
    <div className={`formatted-text ${className}`.trim()} style={style}>
      {blocks.map((block, index) => renderBlock(block, index))}
    </div>
  );
};
