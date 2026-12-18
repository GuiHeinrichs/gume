// Ícones do Gume: um registro só, com nomes do nosso vocabulário, sobre a biblioteca Lucide (traço
// fino, grade de 24, cantos redondos). Para um ícone novo: importe da Lucide e dê um nome aqui.
// As telas só conhecem <Icone nome="..." />, então trocar um desenho é mexer numa linha.
import {
  ArrowRight,
  ArrowUp,
  AtSign,
  AudioLines,
  CalendarClock,
  ChartNoAxesColumn,
  Check,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  CircleHelp,
  Clock,
  Download,
  Eye,
  EyeOff,
  FolderOpen,
  GraduationCap,
  Info,
  KeyRound,
  LayoutDashboard,
  LayoutGrid,
  Lightbulb,
  ListChecks,
  Lock,
  MessagesSquare,
  Minus,
  Palette,
  PanelLeftClose,
  PanelLeftOpen,
  Paperclip,
  PencilLine,
  Plus,
  Radar,
  RotateCcw,
  ScanEye,
  Scissors,
  ShieldCheck,
  SlidersHorizontal,
  Smartphone,
  Sparkles,
  Square,
  Trash2,
  TrendingUp,
  TriangleAlert,
  Trophy,
  Users,
  WandSparkles,
  Wrench,
  X,
  Zap,
  type LucideIcon,
} from 'lucide-react';

const ICONES = {
  // telas
  hoje: LayoutDashboard,
  assistente: MessagesSquare,
  radar: Radar,
  momentos: AudioLines,
  corte: Scissors,
  fila: CalendarClock,
  conta: AtSign,
  desempenho: ChartNoAxesColumn,
  criadores: Users,
  regras: ShieldCheck,
  ajustes: SlidersHorizontal,
  // ações
  mais: Plus,
  seta: ChevronRight,
  ir: ArrowRight,
  clipe: Paperclip,
  enviar: ArrowUp,
  parar: Square,
  lixo: Trash2,
  fechar: X,
  recolher: PanelLeftClose,
  expandir: PanelLeftOpen,
  subir: ChevronUp,
  descer: ChevronDown,
  mostrar: Eye,
  ocultar: EyeOff,
  personalizar: LayoutGrid,
  restaurar: RotateCcw,
  importar: Download,
  corrigir: WandSparkles,
  // assuntos (painel Hoje, Ajustes, guia)
  relogio: Clock,
  trofeu: Trophy,
  tendencia: TrendingUp,
  licao: GraduationCap,
  ideia: Lightbulb,
  automatico: Zap,
  edicao: PencilLine,
  guia: ListChecks,
  ia: Sparkles,
  chave: KeyRound,
  ferramentas: Wrench,
  pasta: FolderOpen,
  aparencia: Palette,
  sobre: Info,
  tiktok: Smartphone,
  // estados
  feito: Check,
  falhou: X,
  recusado: Minus,
  trava: Lock,
  alerta: TriangleAlert,
  duvida: CircleHelp,
  revisor: ScanEye,
} satisfies Record<string, LucideIcon>;

export type NomeIcone = keyof typeof ICONES;

/** Tamanho e traço padrão: 20 px com traço de 1,75 (a classe .ic e o CSS de cada lugar podem mudar). */
const TAMANHO = 20;
const TRACO = 1.75;

/**
 * Ícone de traço. Decorativo: quem dá o nome é o texto ao lado ou o aria-label do botão.
 * `tamanho` em px; `traco` é a espessura na grade de 24.
 */
export function Icone({ nome, tamanho = TAMANHO, traco = TRACO, className = '' }: { nome: NomeIcone; tamanho?: number; traco?: number; className?: string }) {
  const Desenho = ICONES[nome];
  return <Desenho className={`ic ${className}`.trim()} size={tamanho} strokeWidth={traco} aria-hidden="true" focusable="false" />;
}
