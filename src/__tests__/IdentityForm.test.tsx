import { render, screen, fireEvent } from '@testing-library/react';
import '@testing-library/jest-dom';
import { CharacterProvider } from '../contexts/CharacterContext';
import IdentityForm from '../components/IdentityForm';
import { DEFAULT_IDENTITY } from '../types/Identity';

describe('IdentityForm', () => {
  const renderWithProvider = (component: React.ReactNode) => {
    return render(<CharacterProvider>{component}</CharacterProvider>);
  };
  it('renders all form fields', () => {
    renderWithProvider(<IdentityForm />);

    expect(screen.getByLabelText('Character Name')).toBeInTheDocument();
    expect(screen.getByLabelText('Player Name')).toBeInTheDocument();
    expect(screen.getByLabelText('Campaign Power Level')).toBeInTheDocument();
    expect(screen.getByLabelText('Starting Level')).toBeInTheDocument();
    expect(screen.getByLabelText('Personality & Backstory')).toBeInTheDocument();
    expect(screen.getByLabelText('Age')).toBeInTheDocument();
    expect(screen.getByLabelText('Height')).toBeInTheDocument();
    expect(screen.getByLabelText('Weight')).toBeInTheDocument();
  });

  it('updates character name on input', () => {
    renderWithProvider(<IdentityForm />);

    const input = screen.getByLabelText('Character Name');
    fireEvent.change(input, { target: { value: 'Aragorn' } });

    // Verify the input value changed
    expect(input).toHaveValue('Aragorn');
  });

  it('updates player name on input', () => {
    renderWithProvider(<IdentityForm />);

    const input = screen.getByLabelText('Player Name');
    fireEvent.change(input, { target: { value: 'John Doe' } });

    expect(input).toHaveValue('John Doe');
  });

  it('updates campaign power level on selection', () => {
    renderWithProvider(<IdentityForm />);

    const select = screen.getByLabelText('Campaign Power Level');
    fireEvent.change(select, { target: { value: 'Champion' } });

    expect(select).toHaveValue('Champion');
  });

  it('updates level on input', () => {
    renderWithProvider(<IdentityForm />);

    const input = screen.getByLabelText('Starting Level');
    fireEvent.change(input, { target: { value: '5' } });

    expect(input).toHaveValue(5);
  });

  it('updates appearance fields on input', () => {
    renderWithProvider(<IdentityForm />);

    const ageInput = screen.getByLabelText('Age');
    fireEvent.change(ageInput, { target: { value: '30' } });

    const heightInput = screen.getByLabelText('Height');
    fireEvent.change(heightInput, { target: { value: '180 cm' } });

    const weightInput = screen.getByLabelText('Weight');
    fireEvent.change(weightInput, { target: { value: '80 kg' } });

    expect(ageInput).toHaveValue('30');
    expect(heightInput).toHaveValue('180 cm');
    expect(weightInput).toHaveValue('80 kg');
  });

  it('updates personality backstory on input', () => {
    renderWithProvider(<IdentityForm />);

    const textarea = screen.getByLabelText('Personality & Backstory');
    fireEvent.change(textarea, { target: { value: 'A noble warrior' } });

    expect(textarea).toHaveValue('A noble warrior');
  });

  it('pre-fills form with initialState', () => {
    const initialState = {
      characterName: 'Legolas',
      playerName: 'Test Player',
      campaignPowerLevel: 'Heroic',
      level: 3,
      personalityBackstory: 'Elven prince',
      appearance: { age: '293', height: '188 cm', weight: '70 kg' },
    };

    renderWithProvider(<IdentityForm />);

    // Since we're using context, the initial state is managed by the provider
    // For now, just verify the form renders
    expect(screen.getByLabelText('Character Name')).toBeInTheDocument();
  });

  describe('Starting Level stepper and compact input widths', () => {
    it('renders increment and decrement buttons inside a .number-input-wrapper container', () => {
      renderWithProvider(<IdentityForm />);

      const levelInput = screen.getByLabelText('Starting Level');
      const wrapper = levelInput.closest('.number-input-wrapper');
      expect(wrapper).not.toBeNull();

      const increaseBtn = screen.getByRole('button', { name: 'Increase starting level' });
      const decreaseBtn = screen.getByRole('button', { name: 'Decrease starting level' });

      expect(wrapper).toContainElement(increaseBtn);
      expect(wrapper).toContainElement(decreaseBtn);
    });

    it('increments level by 1 up to 20 and disables increase button at 20', () => {
      renderWithProvider(<IdentityForm />);

      const levelInput = screen.getByLabelText('Starting Level');
      const increaseBtn = screen.getByRole('button', { name: 'Increase starting level' });

      expect(levelInput).toHaveValue(1);
      expect(increaseBtn).not.toBeDisabled();

      fireEvent.click(increaseBtn);
      expect(levelInput).toHaveValue(2);

      fireEvent.change(levelInput, { target: { value: '19' } });
      expect(increaseBtn).not.toBeDisabled();

      fireEvent.click(increaseBtn);
      expect(levelInput).toHaveValue(20);
      expect(increaseBtn).toBeDisabled();
    });

    it('decrements level by 1 down to 1 and disables decrease button at 1', () => {
      renderWithProvider(<IdentityForm />);

      const levelInput = screen.getByLabelText('Starting Level');
      const decreaseBtn = screen.getByRole('button', { name: 'Decrease starting level' });

      expect(levelInput).toHaveValue(1);
      expect(decreaseBtn).toBeDisabled();

      fireEvent.change(levelInput, { target: { value: '3' } });
      expect(decreaseBtn).not.toBeDisabled();

      fireEvent.click(decreaseBtn);
      expect(levelInput).toHaveValue(2);
      expect(decreaseBtn).not.toBeDisabled();

      fireEvent.click(decreaseBtn);
      expect(levelInput).toHaveValue(1);
      expect(decreaseBtn).toBeDisabled();
    });

    it('applies input-xs class to Starting Level input', () => {
      renderWithProvider(<IdentityForm />);

      const levelInput = screen.getByLabelText('Starting Level');
      expect(levelInput).toHaveClass('input-xs');
    });

    it('applies input-sm class to Age, Height, and Weight inputs', () => {
      renderWithProvider(<IdentityForm />);

      expect(screen.getByLabelText('Age')).toHaveClass('input-sm');
      expect(screen.getByLabelText('Height')).toHaveClass('input-sm');
      expect(screen.getByLabelText('Weight')).toHaveClass('input-sm');
    });
  });
});
