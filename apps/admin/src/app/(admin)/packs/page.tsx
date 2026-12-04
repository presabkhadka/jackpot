'use client';

import { useState, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Pencil, Plus } from 'lucide-react';
import { toast } from 'sonner';
import type { AdminCreditPackDto } from '@jackpot/shared';
import { creditPackInputSchema, creditPackPatchSchema } from '@jackpot/shared';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { api, ApiError, keys, money, num } from '@/lib/api';

type Form = { slug: string; name: string; credits: string; price: string; currency: string; badge: string; sortOrder: string; active: boolean };

const toForm = (p?: AdminCreditPackDto): Form => ({
  slug: p?.id ?? '',
  name: p?.name ?? '',
  credits: p ? String(p.credits) : '',
  price: p ? (p.priceCents / 100).toFixed(2) : '',
  currency: p?.currency ?? 'usd',
  badge: p?.badge ?? '',
  sortOrder: p ? String(p.sortOrder) : '0',
  active: p?.active ?? true,
});

const fromForm = (f: Form) => ({
  name: f.name,
  credits: Number(f.credits),
  priceCents: Math.round(Number(f.price) * 100),
  currency: f.currency,
  badge: f.badge.trim() || null,
  sortOrder: Number(f.sortOrder),
  active: f.active,
});

export default function PacksPage() {
  const queryClient = useQueryClient();
  const packs = useQuery({ queryKey: keys.packs, queryFn: api.packs });
  const [editing, setEditing] = useState<AdminCreditPackDto | 'new' | null>(null);

  const toggle = useMutation({
    mutationFn: (p: AdminCreditPackDto) => api.updatePack(p.id, { active: !p.active }),
    onSuccess: (p) => {
      toast.success(`${p.name} ${p.active ? 'is on sale' : 'is hidden from the store'}`);
      void queryClient.invalidateQueries({ queryKey: keys.packs });
    },
    onError: (e) => toast.error(e.message),
  });

  return (
    <Card>
      <CardHeader>
        <CardTitle>Credit packs</CardTitle>
        <CardDescription>
          What players can buy. Changes apply to new checkouts only; orders already started keep the price they were shown. Packs can be hidden but never deleted, so
          old purchases keep their history.
        </CardDescription>
        <CardAction>
          <Button onClick={() => setEditing('new')}>
            <Plus /> New pack
          </Button>
        </CardAction>
      </CardHeader>
      <CardContent>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Pack</TableHead>
              <TableHead className="text-right">Credits</TableHead>
              <TableHead className="text-right">Price</TableHead>
              <TableHead className="text-right">Credits per 1.00</TableHead>
              <TableHead>Badge</TableHead>
              <TableHead className="text-right">Order</TableHead>
              <TableHead className="text-right">Sold</TableHead>
              <TableHead>On sale</TableHead>
              <TableHead />
            </TableRow>
          </TableHeader>
          <TableBody>
            {packs.data?.map((p) => (
              <TableRow key={p.uuid} className={p.active ? undefined : 'opacity-60'}>
                <TableCell>
                  <div className="font-medium">{p.name}</div>
                  <div className="font-mono text-xs text-muted-foreground">{p.id}</div>
                </TableCell>
                <TableCell className="text-right tabular-nums">{num(p.credits)}</TableCell>
                <TableCell className="text-right tabular-nums">{money(p.priceCents, p.currency)}</TableCell>
                <TableCell className="text-right tabular-nums">{((p.credits / p.priceCents) * 100).toFixed(1)}</TableCell>
                <TableCell>{p.badge ? <Badge variant="secondary">{p.badge}</Badge> : <span className="text-muted-foreground">–</span>}</TableCell>
                <TableCell className="text-right tabular-nums">{p.sortOrder}</TableCell>
                <TableCell className="text-right tabular-nums">{num(p.sold)}</TableCell>
                <TableCell>
                  <Switch checked={p.active} disabled={toggle.isPending} onCheckedChange={() => toggle.mutate(p)} aria-label={`${p.name} on sale`} />
                </TableCell>
                <TableCell className="text-right">
                  <Button variant="ghost" size="icon" onClick={() => setEditing(p)} aria-label={`Edit ${p.name}`}>
                    <Pencil />
                  </Button>
                </TableCell>
              </TableRow>
            ))}
            {packs.isError && (
              <TableRow>
                <TableCell colSpan={9} className="text-destructive">
                  {packs.error.message}
                </TableCell>
              </TableRow>
            )}
          </TableBody>
        </Table>
      </CardContent>
      {editing && <PackDialog pack={editing === 'new' ? undefined : editing} onClose={() => setEditing(null)} />}
    </Card>
  );
}

function PackDialog({ pack, onClose }: { pack?: AdminCreditPackDto; onClose: () => void }) {
  const queryClient = useQueryClient();
  const [form, setForm] = useState<Form>(() => toForm(pack));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const set = (k: keyof Form) => (e: React.ChangeEvent<HTMLInputElement>) => setForm((f) => ({ ...f, [k]: e.target.value }));

  const save = useMutation({
    mutationFn: async () => {
      const body = fromForm(form);
      const parsed = pack ? creditPackPatchSchema.safeParse(body) : creditPackInputSchema.safeParse({ ...body, slug: form.slug });
      if (!parsed.success) {
        const fe: Record<string, string> = {};
        for (const i of parsed.error.issues) fe[String(i.path[0] === 'priceCents' ? 'price' : i.path[0])] ??= i.message;
        setErrors(fe);
        throw new Error('Check the highlighted fields.');
      }
      return pack ? api.updatePack(pack.id, parsed.data) : api.createPack(parsed.data as never);
    },
    onSuccess: (p) => {
      toast.success(`${p.name} saved`);
      void queryClient.invalidateQueries({ queryKey: keys.packs });
      onClose();
    },
    onError: (e) => {
      if (e instanceof ApiError && e.code === 'SLUG_TAKEN') setErrors({ slug: e.message });
      else toast.error(e.message);
    },
  });

  const field = (k: keyof Form, label: string, props: React.InputHTMLAttributes<HTMLInputElement> = {}) => (
    <div className="grid gap-1.5">
      <Label htmlFor={`pack-${k}`}>{label}</Label>
      <Input id={`pack-${k}`} value={String(form[k])} onChange={set(k)} aria-invalid={!!errors[k]} {...props} />
      {errors[k] && <p className="text-xs text-destructive">{errors[k]}</p>}
    </div>
  );

  function submit(e: FormEvent) {
    e.preventDefault();
    setErrors({});
    save.mutate();
  }

  const preview = Number(form.credits) > 0 && Number(form.price) > 0 ? `${((Number(form.credits) / Number(form.price))).toFixed(1)} credits per 1 ${form.currency.toUpperCase()}` : null;

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <form onSubmit={submit} className="grid gap-4">
          <DialogHeader>
            <DialogTitle>{pack ? `Edit ${pack.name}` : 'New credit pack'}</DialogTitle>
            <DialogDescription>Price is what Stripe charges; credits are added only after the payment succeeds.</DialogDescription>
          </DialogHeader>
          <div className="grid grid-cols-2 gap-3">
            {pack ? (
              <div className="grid gap-1.5">
                <Label>Slug</Label>
                <p className="font-mono text-sm text-muted-foreground">{pack.id}</p>
              </div>
            ) : (
              field('slug', 'Slug', { placeholder: 'mega-pack' })
            )}
            {field('name', 'Name', { placeholder: 'Mega pack' })}
            {field('credits', 'Credits', { inputMode: 'numeric' })}
            {field('price', 'Price', { inputMode: 'decimal', placeholder: '9.99' })}
            {field('currency', 'Currency', { maxLength: 3 })}
            {field('badge', 'Badge (optional)', { placeholder: 'Best value' })}
            {field('sortOrder', 'Sort order', { inputMode: 'numeric' })}
            <div className="flex items-center gap-2 self-end pb-2">
              <Switch id="pack-active" checked={form.active} onCheckedChange={(active) => setForm((f) => ({ ...f, active }))} />
              <Label htmlFor="pack-active">On sale</Label>
            </div>
          </div>
          {preview && <p className="text-xs text-muted-foreground">{preview}</p>}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" disabled={save.isPending}>
              {save.isPending ? 'Saving…' : 'Save'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
