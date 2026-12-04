'use client';

import { useState, type FormEvent } from 'react';
import { useChat } from '@ai-sdk/react';
import { DefaultChatTransport } from 'ai';
import { ArrowUp, Brain, Check, Loader2, Sparkles, Square, Wrench } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { ScrollArea } from '@/components/ui/scroll-area';
import { Textarea } from '@/components/ui/textarea';
import { pct, type GameConfig } from '@/lib/api';
import type { AssistantMessage, Proposal } from '@/lib/assistant';

const SUGGESTIONS = [
  'Explain the current RTP and which prizes drive it.',
  'Bring RTP to about 95% without touching the jackpot.',
  'Make wins more frequent but smaller, keeping RTP the same.',
];

const TOOL_LABEL: Record<string, string> = { analyze_config: 'Analyzing a config', propose_config: 'Preparing a proposal' };

/** Chat with Claude about the game maths. It can analyze and propose; publishing stays a human action. */
export function AssistantPanel({ slug, draft, onLoad }: { slug: string; draft: GameConfig; onLoad: (config: GameConfig) => void }) {
  const [transport] = useState(() => new DefaultChatTransport<AssistantMessage>({ api: '/api/assistant' }));
  const { messages, sendMessage, status, stop, error } = useChat<AssistantMessage>({ transport, throttle: 50 });
  const [input, setInput] = useState('');
  const busy = status === 'submitted' || status === 'streaming';

  function ask(text: string) {
    if (!text.trim() || busy) return;
    void sendMessage({ text }, { body: { slug, draft } });
    setInput('');
  }
  function submit(e: FormEvent) {
    e.preventDefault();
    ask(input);
  }

  return (
    <div className="flex h-full min-h-0 flex-col">
      <ScrollArea className="min-h-0 flex-1">
        <div className="flex flex-col gap-4 p-4">
          {messages.length === 0 && (
            <div className="flex flex-col gap-3">
              <p className="text-sm text-muted-foreground">
                Ask about odds, RTP or prize design. The assistant runs exact analyses and can propose a config; you review it, load it into the editor and publish it
                yourself.
              </p>
              {SUGGESTIONS.map((s) => (
                <Button key={s} variant="outline" className="h-auto justify-start whitespace-normal text-left" onClick={() => ask(s)}>
                  {s}
                </Button>
              ))}
            </div>
          )}
          {messages.map((m) => (
            <div key={m.id} className={m.role === 'user' ? 'ml-8 self-end rounded-lg bg-primary px-3 py-2 text-sm text-primary-foreground' : 'flex flex-col gap-2'}>
              {m.parts.map((part, i) => {
                if (part.type === 'text') return <p key={i} className="whitespace-pre-wrap text-sm leading-relaxed">{part.text}</p>;
                if (part.type === 'reasoning')
                  return part.text ? (
                    <details key={i} className="text-xs text-muted-foreground">
                      <summary className="flex cursor-pointer items-center gap-1">
                        <Brain className="h-3 w-3" /> {part.state === 'streaming' ? 'Thinking…' : 'Thought process'}
                      </summary>
                      <p className="mt-1 whitespace-pre-wrap border-l pl-2">{part.text}</p>
                    </details>
                  ) : null;
                if (part.type === 'dynamic-tool') {
                  const done = part.state === 'output-available';
                  const failed = part.state === 'output-error';
                  return (
                    <div key={i} className="flex items-center gap-2 text-xs text-muted-foreground">
                      {done ? <Check className="h-3 w-3" /> : failed ? <Wrench className="h-3 w-3 text-destructive" /> : <Loader2 className="h-3 w-3 animate-spin" />}
                      {TOOL_LABEL[part.toolName] ?? part.toolName}
                      {done && part.toolName === 'analyze_config' && rtpOf(part.output) && <Badge variant="secondary">RTP {rtpOf(part.output)}</Badge>}
                      {failed && <span className="text-destructive">{part.errorText}</span>}
                    </div>
                  );
                }
                if (part.type === 'data-proposal') return <ProposalCard key={i} proposal={part.data} onLoad={onLoad} />;
                return null;
              })}
            </div>
          ))}
          {status === 'submitted' && (
            <div className="flex items-center gap-2 text-xs text-muted-foreground">
              <Loader2 className="h-3 w-3 animate-spin" /> Thinking…
            </div>
          )}
          {error && <p className="text-sm text-destructive">{error.message}</p>}
        </div>
      </ScrollArea>
      <form onSubmit={submit} className="flex items-end gap-2 border-t p-3">
        <Textarea
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault();
              ask(input);
            }
          }}
          placeholder="Ask about the game maths…"
          className="max-h-40 min-h-10 resize-none"
          aria-label="Message the assistant"
        />
        {busy ? (
          <Button type="button" size="icon" variant="outline" onClick={() => void stop()} aria-label="Stop">
            <Square />
          </Button>
        ) : (
          <Button type="submit" size="icon" disabled={!input.trim()} aria-label="Send">
            <ArrowUp />
          </Button>
        )}
      </form>
    </div>
  );
}

function rtpOf(output: unknown) {
  const o = output as { valid?: boolean; rtp?: number } | undefined;
  return o?.valid && typeof o.rtp === 'number' ? pct(o.rtp) : null;
}

function ProposalCard({ proposal, onLoad }: { proposal: Proposal; onLoad: (c: GameConfig) => void }) {
  const [loaded, setLoaded] = useState(false);
  const a = proposal.analysis;
  return (
    <div className="rounded-lg border border-primary/40 bg-primary/5 p-3">
      <p className="mb-2 flex items-center gap-1.5 text-xs font-medium">
        <Sparkles className="h-3.5 w-3.5" /> Proposed config
      </p>
      <p className="text-sm">{proposal.summary}</p>
      {a?.valid ? (
        <div className="mt-2 flex flex-wrap gap-1.5">
          <Badge variant="secondary">RTP {pct(a.analysis.rtp)}</Badge>
          <Badge variant="secondary">Hit {pct(a.analysis.hitFrequency, 1)}</Badge>
          <Badge variant="secondary">Max {a.analysis.maxMultiplier}×</Badge>
        </div>
      ) : (
        <p className="mt-2 text-xs text-destructive">This proposal doesn&apos;t validate{a ? `: ${a.issues[0]?.message}` : ''}.</p>
      )}
      <Button
        size="sm"
        className="mt-3"
        variant={loaded ? 'outline' : 'default'}
        onClick={() => {
          onLoad(proposal.config as GameConfig);
          setLoaded(true);
        }}
      >
        {loaded ? 'Loaded into editor' : 'Load into editor'}
      </Button>
      <p className="mt-2 text-xs text-muted-foreground">Loading only changes your draft. Review it, then publish from the editor.</p>
    </div>
  );
}
