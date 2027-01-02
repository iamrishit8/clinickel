import Anthropic from '@anthropic-ai/sdk';
import { describe, expect, it, vi } from 'vitest';
import { createClaudeReader, type ClaudeClient } from './claude.ts';
import { createDemoPageReader } from './demo.ts';

const page = { image: '/9j/AAAA', width: 600, height: 800 };

/** A client that answers every request the same way. */
function client(outcome: Partial<Anthropic.Beta.BetaMessage> | Error) {
  const stream = vi.fn<ClaudeClient['beta']['messages']['stream']>(() => ({
    finalMessage: () =>
      outcome instanceof Error
        ? Promise.reject(outcome)
        : Promise.resolve(outcome as Anthropic.Beta.BetaMessage),
  }));
  return { stream, beta: { messages: { stream } } };
}
const text = (value: string) => ({ type: 'text', text: value }) as Anthropic.Beta.BetaTextBlock;
const answered = async () => JSON.stringify(await createDemoPageReader().read(page));

describe('reading with Claude', () => {
  it('sends the picture and its size, and asks for a fixed shape', async () => {
    const fake = client({ stop_reason: 'end_turn', content: [text(await answered())] });
    await expect(createClaudeReader(fake).read(page)).resolves.toMatchObject({ missed: false });
    const [params] = fake.stream.mock.calls[0] ?? [];
    expect(params?.model).toBe('claude-opus-5-6');
    expect(params?.output_config?.format?.type).toBe('json_schema');
    expect(params?.messages[0]?.content).toMatchObject([
      { type: 'image', source: { data: page.image, media_type: 'image/jpeg' } },
      { type: 'text', text: 'Transcribe this page. It is 600 by 800 pixels.' },
    ]);
  });

  it('takes the answer of the model that finished, after a fallback', async () => {
    const content = [
      text('{"date"'),
      { type: 'fallback' } as Anthropic.Beta.BetaContentBlock,
      text(await answered()),
    ];
    const reader = createClaudeReader(client({ stop_reason: 'end_turn', content }));
    await expect(reader.read(page)).resolves.toHaveProperty('medicines');
  });

  it.each([
    ['refused', { stop_reason: 'refusal', content: [] }],
    ['unusable', { stop_reason: 'max_tokens', content: [text('{')] }],
    ['unusable', { stop_reason: 'end_turn', content: [text('{"date": 1}')] }],
    ['unreachable', new Anthropic.APIConnectionError({ message: 'no internet' })],
    ['unreachable', Anthropic.APIError.generate(529, undefined, 'busy', new Headers())],
    ['rejected', Anthropic.APIError.generate(401, undefined, 'bad key', new Headers())],
  ] as const)('reports a %s page', async (failure, outcome) => {
    const reader = createClaudeReader(client(outcome as Error));
    await expect(reader.read(page)).rejects.toMatchObject({ failure });
  });
});
