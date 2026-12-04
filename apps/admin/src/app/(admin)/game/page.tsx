'use client';

import { useEffect, useState } from 'react';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { RotateCcw, Sparkles, Upload } from 'lucide-react';
import { toast } from 'sonner';
import { AnalysisPanel, RTP_LIMIT } from '@/components/game/AnalysisPanel';
import { AssistantPanel } from '@/components/game/AssistantPanel';
import { BetsEditor, JsonEditor, PaytableEditor, ReelOddsEditor, SymbolsEditor, type Edit } from '@/components/game/editors';
import { VersionsCard } from '@/components/game/VersionsCard';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Label } from '@/components/ui/label';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { Skeleton } from '@/components/ui/skeleton';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Textarea } from '@/components/ui/textarea';
import { useDebounced } from '@/hooks/use-debounced';
import { api, GAME_SLUG, keys, pct, type GameConfig } from '@/lib/api';

export default function GamePage() {
  const queryClient = useQueryClient();
  const game = useQuery({ queryKey: keys.game(GAME_SLUG), queryFn: () => api.game(GAME_SLUG) });
  const live = game.data?.config as GameConfig | undefined;

  // null = no edits yet (the draft is the live config).
  const [draft, setDraft] = useState<GameConfig | null>(null);
  // Bumped when the draft is replaced wholesale, so editors with local text state remount.
  const [revision, setRevision] = useState(0);
  const [assistantOpen, setAssistantOpen] = useState(false);
  const [publishOpen, setPublishOpen] = useState(false);
  const [note, setNote] = useState('');

  const current = draft ?? live;
  const json = current ? JSON.stringify(current) : '';
  const dirty = !!draft && !!live && json !== JSON.stringify(live);

  const analyzed = useDebounced(json, 350);
  const analysis = useQuery({
    queryKey: ['analyze', GAME_SLUG, analyzed],
    queryFn: () => api.analyze(GAME_SLUG, JSON.parse(analyzed)),
    enabled: !!analyzed,
    placeholderData: keepPreviousData,
    staleTime: Infinity,
  });

  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);

  const replace = (config: GameConfig | null) => {
    setDraft(config);
    setRevision((r) => r + 1);
  };

  const edit: Edit = (recipe) => {
    if (!current) return;
    const next = structuredClone(current);
    recipe(next);
    setDraft(next);
  };

  const publish = useMutation({
    mutationFn: () => api.publish(GAME_SLUG, current, note.trim() || undefined),
    onSuccess: (r) => {
      toast.success(r.created ? `Published v${r.version} · RTP ${(r.rtpBasisPoints / 100).toFixed(2)}%` : `No changes: v${r.version} already has this config`);
      setPublishOpen(false);
      setNote('');
      replace(null);
      void queryClient.invalidateQueries({ queryKey: keys.game(GAME_SLUG) });
    },
    onError: (e) => toast.error(e.message),
  });

  if (game.isPending) return <Skeleton className="h-96" />;
  if (game.isError || !current || !game.data) return <p className="text-sm text-destructive">{game.error?.message ?? 'Game not found.'}</p>;

  const liveVersion = game.data.versions.find((v) => v.version === game.data.currentVersion);
  const liveRtp = liveVersion ? liveVersion.rtpBasisPoints / 10_000 : undefined;
  const result = analysis.data;
  const fresh = analyzed === json && !analysis.isFetching;
  const canPublish = dirty && fresh && result?.valid === true && result.analysis.rtp < RTP_LIMIT;
  const blockedReason = !dirty
    ? 'No changes to publish'
    : !fresh
      ? 'Waiting for the analysis'
      : !result?.valid
        ? 'Fix the problems shown in the analysis'
        : result.analysis.rtp >= RTP_LIMIT
          ? `RTP must be below ${pct(RTP_LIMIT, 0)}`
          : null;

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <h2 className="text-lg font-semibold">{game.data.name}</h2>
          <Badge variant="outline">Live v{game.data.currentVersion}</Badge>
          {dirty && <Badge variant="secondary">Unpublished changes</Badge>}
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" onClick={() => setAssistantOpen(true)}>
            <Sparkles /> Assistant
          </Button>
          <Button variant="outline" disabled={!dirty} onClick={() => replace(null)}>
            <RotateCcw /> Discard changes
          </Button>
          <Button disabled={!canPublish} title={blockedReason ?? undefined} onClick={() => setPublishOpen(true)}>
            <Upload /> Publish
          </Button>
        </div>
      </div>

      <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_380px]">
        <Card>
          <CardHeader>
            <CardTitle>Configuration</CardTitle>
            <CardDescription>Edits stay in this draft until you publish. Publishing creates a new version; spins in progress are not affected.</CardDescription>
          </CardHeader>
          <CardContent>
            <Tabs defaultValue="paytable" key={revision}>
              <TabsList className="flex-wrap">
                <TabsTrigger value="paytable">Prizes</TabsTrigger>
                <TabsTrigger value="odds">Reel odds</TabsTrigger>
                <TabsTrigger value="symbols">Symbols</TabsTrigger>
                <TabsTrigger value="bets">Bets & timing</TabsTrigger>
                <TabsTrigger value="json">JSON</TabsTrigger>
              </TabsList>
              <TabsContent value="paytable" className="pt-4">
                <PaytableEditor config={current} edit={edit} />
              </TabsContent>
              <TabsContent value="odds" className="pt-4">
                <ReelOddsEditor config={current} edit={edit} />
              </TabsContent>
              <TabsContent value="symbols" className="pt-4">
                <SymbolsEditor config={current} edit={edit} />
              </TabsContent>
              <TabsContent value="bets" className="pt-4">
                <BetsEditor config={current} edit={edit} />
              </TabsContent>
              <TabsContent value="json" className="pt-4">
                <JsonEditor config={current} onApply={(c) => replace(c)} />
              </TabsContent>
            </Tabs>
          </CardContent>
        </Card>

        <div className="flex flex-col gap-4">
          <Card>
            <CardHeader>
              <CardTitle>{dirty ? 'Draft analysis' : 'Live analysis'}</CardTitle>
              <CardDescription>Updates as you edit.</CardDescription>
            </CardHeader>
            <CardContent>
              {analysis.isError ? (
                <p className="text-sm text-destructive">{analysis.error.message}</p>
              ) : (
                <AnalysisPanel result={result} liveRtp={dirty ? liveRtp : undefined} loading={!fresh} />
              )}
            </CardContent>
          </Card>
          <VersionsCard game={game.data} />
        </div>
      </div>

      <Sheet open={assistantOpen} onOpenChange={setAssistantOpen}>
        <SheetContent className="flex w-full flex-col gap-0 p-0 sm:max-w-md">
          <SheetHeader className="border-b">
            <SheetTitle className="flex items-center gap-2">
              <Sparkles className="h-4 w-4" /> Game assistant
            </SheetTitle>
            <SheetDescription>Powered by Claude. It sees the live config and your draft, and can only suggest changes.</SheetDescription>
          </SheetHeader>
          <AssistantPanel
            slug={GAME_SLUG}
            draft={current}
            onLoad={(c) => {
              replace(c);
              toast.success('Proposal loaded into the draft. Review it before publishing.');
            }}
          />
        </SheetContent>
      </Sheet>

      <Dialog open={publishOpen} onOpenChange={setPublishOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Publish a new version?</DialogTitle>
            <DialogDescription>New spins use it immediately. Earlier versions stay available for rollback.</DialogDescription>
          </DialogHeader>
          {result?.valid && (
            <div className="grid grid-cols-2 gap-2 text-sm">
              <div className="rounded-lg border p-3">
                <p className="text-xs text-muted-foreground">Live v{game.data.currentVersion}</p>
                <p className="font-semibold tabular-nums">RTP {liveRtp === undefined ? '–' : pct(liveRtp)}</p>
              </div>
              <div className="rounded-lg border border-primary p-3">
                <p className="text-xs text-muted-foreground">New version</p>
                <p className="font-semibold tabular-nums">RTP {pct(result.analysis.rtp)}</p>
              </div>
            </div>
          )}
          <div className="grid gap-1.5">
            <Label htmlFor="publish-note">Note for the audit log (optional)</Label>
            <Textarea id="publish-note" value={note} maxLength={200} onChange={(e) => setNote(e.target.value)} placeholder="Why this change?" />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setPublishOpen(false)}>
              Cancel
            </Button>
            <Button disabled={!canPublish || publish.isPending} onClick={() => publish.mutate()}>
              {publish.isPending ? 'Publishing…' : 'Publish'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
