import type { PlanFeature } from '@intelligentflow/core';
import {
  Bell,
  BriefcaseBusiness,
  Factory,
  History,
  LayoutDashboard,
  Link2,
  type LucideIcon,
  Megaphone,
  MessagesSquare,
  PanelsTopLeft,
  Radio,
  Search,
  Send,
  Settings,
  Store,
  Target,
  TrendingUp,
  UserPlus,
  Users,
  Workflow,
} from 'lucide-react';

export interface ItemMenu {
  rota: string;
  rotulo: string;
  icone: LucideIcon;
  /** Recurso de plano exigido. Sem ele, o item aparece com cadeado. */
  recurso?: PlanFeature;
  secao: string;
}

// Ordem exata de docs/01-ESPECIFICACAO-TELAS.md ("Menu, na ordem").
export const MENU: readonly ItemMenu[] = [
  { rota: '/', rotulo: 'Dashboard', icone: LayoutDashboard, secao: 'Visão geral' },
  { rota: '/marketplaces', rotulo: 'Marketplaces', icone: Store, secao: 'Configuração' },
  { rota: '/canais', rotulo: 'Canais', icone: MessagesSquare, secao: 'Configuração' },
  { rota: '/grupos', rotulo: 'Grupos', icone: Users, secao: 'Configuração' },
  { rota: '/produtos', rotulo: 'Produtos', icone: Search, secao: 'Operação' },
  { rota: '/producao', rotulo: 'Produção', icone: Factory, secao: 'Operação' },
  { rota: '/automacoes', rotulo: 'Automações', icone: Workflow, secao: 'Operação' },
  { rota: '/convite-automatico', rotulo: 'Convite Automático', icone: UserPlus, secao: 'Operação' },
  { rota: '/disparar', rotulo: 'Disparar', icone: Send, secao: 'Operação' },
  { rota: '/transmissao', rotulo: 'Transmissão', icone: Radio, recurso: 'transmissao', secao: 'Operação' },
  { rota: '/visao-business', rotulo: 'Visão Business', icone: BriefcaseBusiness, recurso: 'business', secao: 'Crescimento' },
  { rota: '/links-inteligentes', rotulo: 'Links Inteligentes', icone: Link2, recurso: 'links', secao: 'Crescimento' },
  { rota: '/paginas-ponte', rotulo: 'Páginas Ponte', icone: PanelsTopLeft, recurso: 'paginas_ponte', secao: 'Crescimento' },
  { rota: '/meta-ads', rotulo: 'Meta Ads', icone: Megaphone, recurso: 'meta_ads', secao: 'Crescimento' },
  { rota: '/campanhas', rotulo: 'Campanhas', icone: Target, recurso: 'campanhas', secao: 'Crescimento' },
  { rota: '/monitoramento', rotulo: 'Monitoramento', icone: TrendingUp, recurso: 'monitoramento', secao: 'Crescimento' },
  { rota: '/historico', rotulo: 'Histórico', icone: History, secao: 'Conta' },
  { rota: '/avisos', rotulo: 'Avisos', icone: Bell, secao: 'Conta' },
  { rota: '/configuracoes', rotulo: 'Configurações', icone: Settings, secao: 'Conta' },
];
