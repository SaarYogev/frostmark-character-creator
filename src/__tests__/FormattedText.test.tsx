import React from 'react';
import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import { FormattedText } from '../components/FormattedText';

describe('FormattedText component', () => {
  it('returns null for empty or null text without crashing', () => {
    const { container } = render(<FormattedText text="" />);
    expect(container.firstChild).toBeNull();
  });

  it('renders plain paragraphs within a container', () => {
    render(<FormattedText text="A simple spell creates a harmless sensory effect." />);
    expect(screen.getByText(/A simple spell creates a harmless sensory effect./)).toBeInTheDocument();
  });

  it('renders polyhedral dice notation with SVG icons and die size classes', () => {
    const { container } = render(
      <FormattedText text="Roll 1d6 piercing damage plus 2d20 on a critical check." />
    );
    const d6Element = container.querySelector('.dice-roll.dice-d6');
    const d20Element = container.querySelector('.dice-roll.dice-d20');

    expect(d6Element).toBeInTheDocument();
    expect(d6Element?.textContent).toContain('1d6');
    expect(d6Element?.querySelector('svg.die-d6')).toBeInTheDocument();

    expect(d20Element).toBeInTheDocument();
    expect(d20Element?.textContent).toContain('2d20');
    expect(d20Element?.querySelector('svg.die-d20')).toBeInTheDocument();
  });

  it('renders advantage and disadvantage badges', () => {
    const { container } = render(
      <FormattedText text="Grants advantage on checks, but you suffer disadvantage on saves." />
    );
    const adv = container.querySelector('.ttrpg-badge.ttrpg-advantage');
    const disadv = container.querySelector('.ttrpg-badge.ttrpg-disadvantage');

    expect(adv).toBeInTheDocument();
    expect(adv?.textContent).toContain('advantage');

    expect(disadv).toBeInTheDocument();
    expect(disadv?.textContent).toContain('disadvantage');
  });

  it('renders saving throws with defense icon badge', () => {
    const { container } = render(
      <FormattedText text="Target must succeed on a Dexterity saving throw." />
    );
    const save = container.querySelector('.saving-throw');
    expect(save).toBeInTheDocument();
    expect(save?.textContent).toContain('Dexterity saving throw');
  });

  it('renders status conditions with condition styling', () => {
    const { container } = render(
      <FormattedText text="The creature is charmed and incapacitated." />
    );
    const conditions = container.querySelectorAll('.condition-term');
    expect(conditions).toHaveLength(2);
    expect(conditions[0].textContent).toBe('charmed');
    expect(conditions[1].textContent).toBe('incapacitated');
  });

  it('renders action economy timing pills', () => {
    const { container } = render(
      <FormattedText text="As a bonus action, you prepare a reaction against enemy movement." />
    );
    const bonus = container.querySelector('.action-pill.action-bonus');
    const reaction = container.querySelector('.action-pill.action-reaction');

    expect(bonus).toBeInTheDocument();
    expect(bonus?.textContent).toContain('bonus action');

    expect(reaction).toBeInTheDocument();
    expect(reaction?.textContent).toContain('reaction');
  });

  it('renders bracketed game terminology as styled em.game-term', () => {
    const { container } = render(
      <FormattedText text="You gain advanced picks in [Artistry]." />
    );
    const term = container.querySelector('em.game-term');
    expect(term).toBeInTheDocument();
    expect(term?.textContent).toBe('Artistry');
  });

  it('renders bullet lists into semantic ul and li tags', () => {
    const input = `Options:
▪ First benefit
▪ Second benefit`;
    const { container } = render(<FormattedText text={input} />);
    const list = container.querySelector('ul');
    const items = container.querySelectorAll('li');

    expect(list).toBeInTheDocument();
    expect(items).toHaveLength(2);
    expect(items[0].textContent).toContain('First benefit');
    expect(items[1].textContent).toContain('Second benefit');
  });

  it('renders all polyhedral die sizes with isometric wireframe SVGs', () => {
    const diceText = 'Roll 1d4, 2d6, 3d8, 4d10, 5d12, 1d20, and 1d100.';
    const { container } = render(<FormattedText text={diceText} />);

    const sizes = [4, 6, 8, 10, 12, 20, 100];
    for (const size of sizes) {
      const dieEl = container.querySelector(`.dice-roll.dice-d${size}`);
      expect(dieEl).toBeInTheDocument();
      const svg = dieEl?.querySelector('svg');
      expect(svg).toBeInTheDocument();
      expect(svg?.getAttribute('viewBox')).toBe('0 0 216 216');
      expect(svg?.querySelector('path')).toBeInTheDocument();
    }
  });
});
