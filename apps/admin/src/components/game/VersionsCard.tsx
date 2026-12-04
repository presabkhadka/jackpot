'use client';

import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import type { AdminGameDto } from '@jackpot/shared';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { api, keys, num, when } from '@/lib/api';

export function VersionsCard({ game }: { game: AdminGameDto }) {
  const queryClient = useQueryClient();
  const [target, setTarget] = useState<number | null>(null);
  const activate = useMutation({
    mutationFn: (version: number) => api.activate(game.slug, version),
    onSuccess: (r) => {
      toast.success(`Version ${r.version} is live`);
      setTarget(null);
      void queryClient.invalidateQueries({ queryKey: keys.game(game.slug) });
    },
    onError: (e) => toast.error(e.message),
  });

  return (
    <Card>
      <CardHeader>
        <CardTitle>Versions</CardTitle>
        <CardDescription>Every publish is kept, unchanged. Spins record the version they were played on.</CardDescription>
      </CardHeader>
      <CardContent>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Version</TableHead>
              <TableHead className="text-right">RTP</TableHead>
              <TableHead className="text-right">Spins</TableHead>
              <TableHead>Published</TableHead>
              <TableHead />
            </TableRow>
          </TableHeader>
          <TableBody>
            {game.versions.map((v) => (
              <TableRow key={v.version}>
                <TableCell className="font-medium">
                  v{v.version} {v.version === game.currentVersion && <Badge className="ml-1">Live</Badge>}
                </TableCell>
                <TableCell className="text-right tabular-nums">{(v.rtpBasisPoints / 100).toFixed(2)}%</TableCell>
                <TableCell className="text-right tabular-nums">{num(v.spins)}</TableCell>
                <TableCell className="text-muted-foreground">{when(v.createdAt)}</TableCell>
                <TableCell className="text-right">
                  {v.version !== game.currentVersion && (
                    <Button variant="outline" size="sm" onClick={() => setTarget(v.version)}>
                      Make live
                    </Button>
                  )}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </CardContent>
      <Dialog open={target !== null} onOpenChange={(o) => !o && setTarget(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Roll back to v{target}?</DialogTitle>
            <DialogDescription>New spins will use version {target}. Spins already played keep their version. You can switch back at any time.</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setTarget(null)}>
              Cancel
            </Button>
            <Button disabled={activate.isPending} onClick={() => target !== null && activate.mutate(target)}>
              {activate.isPending ? 'Switching…' : `Make v${target} live`}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Card>
  );
}
