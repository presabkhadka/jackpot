'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowLeftRight,
  Cherry,
  Gift,
  Gauge,
  LogOut,
  Package,
  ScrollText,
  SlidersHorizontal,
  Users,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Separator } from '@/components/ui/separator';
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarInset,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarProvider,
  SidebarTrigger,
} from '@/components/ui/sidebar';
import { Skeleton } from '@/components/ui/skeleton';
import { ThemeToggle } from './ThemeToggle';
import { api, ApiError, keys } from '@/lib/api';

const NAV = [
  { href: '/', label: 'Overview', icon: Gauge },
  { href: '/game', label: 'Game config', icon: SlidersHorizontal },
  { href: '/packs', label: 'Credit packs', icon: Package },
  { href: '/players', label: 'Players', icon: Users },
  { href: '/credits', label: 'Give credits', icon: Gift },
  { href: '/transactions', label: 'Transactions', icon: ArrowLeftRight },
  { href: '/audit', label: 'Audit log', icon: ScrollText },
] as const;

export function AdminShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const queryClient = useQueryClient();
  const me = useQuery({ queryKey: keys.me, queryFn: api.me });
  const mfa = useQuery({
    queryKey: keys.mfa,
    queryFn: api.mfaStatus,
    enabled: me.data?.role === 'ADMIN',
  });

  const unauthenticated =
    me.error instanceof ApiError && me.error.status === 401;
  // Admin pages need a session that has passed two-factor sign-in.
  const needsMfa = mfa.data !== undefined && !mfa.data.verified;
  useEffect(() => {
    if (unauthenticated) router.replace('/login');
    else if (needsMfa) router.replace('/mfa');
  }, [unauthenticated, needsMfa, router]);

  async function logout() {
    await api.logout().catch(() => undefined);
    queryClient.clear();
    router.replace('/login');
  }

  if (
    me.isPending ||
    unauthenticated ||
    (me.data?.role === 'ADMIN' && (mfa.isPending || needsMfa))
  ) {
    return (
      <div className="flex min-h-screen items-center justify-center">
        <Skeleton className="h-8 w-48" />
      </div>
    );
  }
  if (me.isError || me.data.role !== 'ADMIN') {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center gap-3 p-6 text-center">
        <h1 className="text-lg font-semibold">Admins only</h1>
        <p className="max-w-sm text-sm text-muted-foreground">
          {me.isError
            ? me.error.message
            : `${me.data.email} is signed in as a player. Ask an operator to run pnpm admin:grant for this account.`}
        </p>
        <Button variant="outline" onClick={logout}>
          Sign out
        </Button>
      </div>
    );
  }

  const current = NAV.find((n) =>
    n.href === '/' ? pathname === '/' : pathname.startsWith(n.href),
  );

  return (
    <SidebarProvider>
      <Sidebar>
        <SidebarHeader>
          <div className="flex items-center gap-2 px-2 py-1.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-md bg-primary text-primary-foreground">
              <Cherry className="h-4 w-4" />
            </div>
            <div className="flex flex-col leading-tight">
              <span className="text-sm font-semibold">Fruit Machine</span>
              <span className="text-xs text-muted-foreground">Admin</span>
            </div>
          </div>
        </SidebarHeader>
        <SidebarContent>
          <SidebarGroup>
            <SidebarGroupLabel>Manage</SidebarGroupLabel>
            <SidebarGroupContent>
              <SidebarMenu>
                {NAV.map((item) => (
                  <SidebarMenuItem key={item.href}>
                    <SidebarMenuButton
                      asChild
                      isActive={current?.href === item.href}
                    >
                      <Link href={item.href}>
                        <item.icon />
                        <span>{item.label}</span>
                      </Link>
                    </SidebarMenuButton>
                  </SidebarMenuItem>
                ))}
              </SidebarMenu>
            </SidebarGroupContent>
          </SidebarGroup>
        </SidebarContent>
        <SidebarFooter>
          <div className="flex items-center justify-between gap-2 px-2 py-1">
            <div className="min-w-0">
              <p className="truncate text-sm font-medium">{me.data.username}</p>
              <p className="truncate text-xs text-muted-foreground">
                {me.data.email}
              </p>
            </div>
            <Button
              variant="ghost"
              size="icon"
              onClick={logout}
              aria-label="Sign out"
            >
              <LogOut />
            </Button>
          </div>
        </SidebarFooter>
      </Sidebar>
      <SidebarInset>
        <header className="flex h-14 items-center gap-2 border-b px-4">
          <SidebarTrigger />
          <Separator orientation="vertical" className="mr-1 h-4" />
          <h1 className="text-sm font-medium">{current?.label ?? 'Admin'}</h1>
          <div className="ml-auto">
            <ThemeToggle />
          </div>
        </header>
        <div className="flex-1 p-4 md:p-6">{children}</div>
      </SidebarInset>
    </SidebarProvider>
  );
}
