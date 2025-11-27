/**
 * Deepgram Configuration Constants
 * Mirrors jasmine-cairiqclinical-app/src/utils/deepgramConstants.ts
 */

import type {StsConfig} from './deepgramUtils';

export const stsConfig: StsConfig = {
  type: 'Settings',
  audio: {
    input: {
      encoding: 'linear16',
      sample_rate: 16000,
    },
    output: {
      encoding: 'linear16',
      sample_rate: 24000,
      container: 'none',
    },
  },
  agent: {
    listen: {
      provider: {
        type: 'deepgram',
        model: 'nova-3', // Using latest Nova-3 model
      },
    },
    think: {
      provider: {
        type: 'open_ai',
        model: 'gpt-4o-mini', // Using OpenAI's gpt-4o-mini model
      },
      prompt: '', // Prompt is managed by backend with real patient context
    },
    speak: {
      provider: {
        type: 'deepgram',
        model: 'aura-2-helena-en', // Using Aura-2 Helena voice model
      },
    },
    // Greeting is handled by the backend with patient context
  },
  experimental: true,
};
