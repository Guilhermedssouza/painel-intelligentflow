import type { LucideIcon } from 'lucide-react';
import { Card } from '@/components/ui/card';

export function StatCard({ rotulo, valor, icone: Icone }: { rotulo: string; valor: string | number; icone?: LucideIcon }) {
  return (
    <Card className="gap-2 py-4">
      <div className="flex items-center justify-between px-4 text-sm text-muted-foreground">
        <span>{rotulo}</span>
        {Icone && <Icone className="size-4" />}
      </div>
      <div className="px-4 text-2xl font-bold tabular-nums">{valor}</div>
    </Card>
  );
}
