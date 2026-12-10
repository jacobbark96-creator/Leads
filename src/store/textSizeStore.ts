import { create } from 'zustand';
import { persist } from 'zustand/middleware';

export type TextSizeOption = 'small' | 'normal' | 'large' | 'xlarge' | 'huge';

// Multipliers applied on top of the lead details page's fitted zoom.
export const TEXT_SIZE_SCALES: Record<TextSizeOption, number> = {
  small: 0.85,
  normal: 1,
  large: 1.15,
  xlarge: 1.3,
  huge: 1.5,
};

export const TEXT_SIZE_OPTIONS: { value: TextSizeOption; label: string }[] = [
  { value: 'small', label: 'Small' },
  { value: 'normal', label: 'Normal' },
  { value: 'large', label: 'Large' },
  { value: 'xlarge', label: 'Extra Large' },
  { value: 'huge', label: 'Huge' },
];

export const getTextSizeScale = (size: TextSizeOption): number => TEXT_SIZE_SCALES[size] ?? 1;

interface TextSizeState {
  textSize: TextSizeOption;
  setTextSize: (size: TextSizeOption) => void;
}

export const useTextSizeStore = create<TextSizeState>()(
  persist(
    (set) => ({
      textSize: 'normal',
      setTextSize: (textSize) => set({ textSize }),
    }),
    {
      name: 'text-size-storage',
    }
  )
);
