// Iconos: Lucide (https://lucide.dev, licencia ISC). Se usan por nombre corto con <Icon n="..." />.
import type { CSSProperties } from 'react';
import {
  Archive, ArrowDown, ArrowLeftRight, ArrowUp, Asterisk, Bell, BookOpen, Bot, Box, Brain, Briefcase, Cake, Calendar, Camera, Car, ChartColumn,
  ChartLine, Check, ChevronDown, ChevronLeft, ChevronRight, ChevronsUpDown, CircleCheck, CircleX, Clapperboard, Clock, Cloud, Code,
  CodeXml, Columns2, Command, Cpu, Database, Download, Dumbbell, Ellipsis, Eye, File, FlaskConical, Folder, FoldVertical,
  Gamepad2, GitBranch, GitCommitHorizontal, Globe, GraduationCap, HardDrive, Hash, Headphones, Heart, Hexagon, House, Image,
  EyeOff, ExternalLink, Info, Keyboard, Layers, LayoutGrid, Leaf, Lightbulb, Link, List, ListFilter, Lock, LogIn, LogOut, Mail, Maximize2,
  MessageCircleQuestion, MessageSquare, Mic, Moon, Music, Network, Newspaper, Orbit, Package, Palette, PanelLeft, Pause, Pencil,
  Monitor, MousePointerClick, Pin, Pizza, Plug, Plane, Play, Plus, Power, Puzzle, Receipt, RefreshCw, Rocket, Search, Server, Settings, ShieldCheck, ShoppingCart,
  Smartphone, Sparkles, User, Square, SquareTerminal, Store, Sun, Timer, Trash2, TriangleAlert, Undo2, Wand, Wrench, X, Zap,
  type LucideIcon,
} from 'lucide-react';
import { COLOR_HEX, colorBg } from './util';

const I: Record<string, LucideIcon> = {
  // Agentes y roles
  claude: Asterisk, batuta: Wand, antigravity: Orbit, codex: Hexagon, opencode: CodeXml, bot: Bot, codigo: CodeXml,
  // Interfaz
  sidebar: PanelLeft, server: Server, monitor: Monitor, grid: LayoutGrid, terminal: SquareTerminal, branch: GitBranch, folder: Folder,
  right: ChevronRight, left: ChevronLeft, down: ChevronDown, updown: ChevronsUpDown, check: Check, x: X, xc: CircleX,
  checkc: CircleCheck, clock: Clock, plus: Plus, up: ArrowUp, arrowdown: ArrowDown, pencil: Pencil, search: Search,
  sort: ListFilter, more: Ellipsis, question: MessageCircleQuestion, shield: ShieldCheck, image: Image, camera: Camera, mic: Mic,
  file: File, undo: Undo2, commit: GitCommitHorizontal, expand: Maximize2, eye: Eye, eyeoff: EyeOff, external: ExternalLink, lock: Lock, refresh: RefreshCw, globe: Globe, play: Play,
  stop: Square, trash: Trash2, archive: Archive, sun: Sun, moon: Moon, logout: LogOut, login: LogIn, download: Download, link: Link,
  zap: Zap, list: List, compact: FoldVertical, alert: TriangleAlert, pin: Pin, cpu: Cpu, disk: HardDrive, pause: Pause,
  chart: ChartLine, split: Columns2, map: Network, sparkle: Sparkles, calendar: Calendar, book: BookOpen, keyboard: Keyboard,
  swap: ArrowLeftRight, pointer: MousePointerClick, hash: Hash, command: Command, power: Power, bell: Bell, settings: Settings, user: User, info: Info,
};

export function Icon({ n, size, style, className }: { n: string; size?: number; style?: CSSProperties; className?: string }) {
  const C = I[n] || PROJ[n];
  if (!C) return null;
  return <C className={'i ' + (className || '')} style={size ? { width: size, height: size, ...style } : style} strokeWidth={1.75} aria-hidden="true" />;
}

// ---------- iconos de proyecto (y de recetas) ----------
const PROJ: Record<string, LucideIcon> = {
  folder: Folder, code: Code, terminal: SquareTerminal, globe: Globe, smartphone: Smartphone, server: Server, database: Database,
  cloud: Cloud, box: Box, package: Package, layers: Layers, puzzle: Puzzle, plug: Plug, wrench: Wrench, settings: Settings, flask: FlaskConical,
  rocket: Rocket, zap: Zap, brain: Brain, bot: Bot, sparkle: Sparkles, lock: Lock, chart: ChartColumn, receipt: Receipt,
  cart: ShoppingCart, store: Store, briefcase: Briefcase, mail: Mail, message: MessageSquare, camera: Camera, image: Image,
  film: Clapperboard, music: Music, headphones: Headphones, palette: Palette, book: BookOpen, news: Newspaper, school: GraduationCap,
  timer: Timer, calendar: Calendar, home: House, lightbulb: Lightbulb, heart: Heart, leaf: Leaf, cake: Cake, pizza: Pizza,
  game: Gamepad2, gym: Dumbbell, car: Car, plane: Plane,
};
export const PROJECT_ICONS = Object.keys(PROJ);

// Los emojis de antes se ven con su equivalente de Lucide (sin tocar lo guardado).
const EMOJI: Record<string, string> = {
  '📁': 'folder', '🗂': 'folder', '🎼': 'music', '🎧': 'headphones', '📸': 'camera', '🛒': 'cart', '🍰': 'cake', '⏱': 'timer',
  '🎬': 'film', '🧪': 'flask', '🤖': 'bot', '📊': 'chart', '🧾': 'receipt', '💬': 'message', '🎨': 'palette', '🛠': 'wrench',
  '🌐': 'globe', '📱': 'smartphone', '🔒': 'lock', '📚': 'book', '🚀': 'rocket', '🧠': 'brain', '🏠': 'home', '💡': 'lightbulb',
  '⚙️': 'settings', '⚙': 'settings', '🦊': 'sparkle', '🌱': 'leaf', '🍕': 'pizza', '🧩': 'puzzle', '✉️': 'mail', '⚡': 'zap',
  '📝': 'book', '🔁': 'refresh', '🧹': 'wrench', '🐛': 'flask', '✅': 'checkc', '🔍': 'search', '📦': 'package', '☁️': 'cloud',
};
/** Nombre de icono de un proyecto o receta: los nombres nuevos tal cual, los emojis antiguos traducidos. */
export const glyphOf = (icon?: string | null) => (icon && (PROJ[icon] || I[icon]) ? icon : EMOJI[icon || ''] || 'folder');

/** Icono de proyecto: el símbolo en el color del proyecto sobre su tono suave. */
export function ProjIcon({ icon, color, size = 18, className }: { icon?: string | null; color?: string; size?: number; className?: string }) {
  const g = glyphOf(icon);
  return (
    <span className={'pi ' + (className || '')} style={{ width: size, height: size, background: colorBg(color || 'gray'), color: COLOR_HEX[color || 'gray'] || COLOR_HEX.gray }}>
      <Icon n={g} size={Math.round(size * 0.64)} />
    </span>
  );
}
