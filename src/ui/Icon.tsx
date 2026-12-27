// Lucide icon by name. Common icons are bundled; any other lucide name is fetched on first use.

import { useEffect, useState } from 'react';
import type { LucideIcon } from 'lucide-react';
import {
  Activity, Archive, ArrowDown, ArrowLeft, ArrowRight, ArrowUp, ArrowUpDown, Bell, BookMarked, BookOpen, Bot, Boxes,
  CalendarClock, Camera, Check, ChevronDown, ChevronLeft, ChevronRight, ChevronUp, Circle, CircleAlert, CircleCheck,
  CircleDot, CircleHelp, CircleX, Clock, Columns2, Columns3, Compass, Copy, CopyPlus, CornerDownRight, Crop, Download, Ellipsis,
  ExternalLink, Eye, EyeOff, FileDown, FileText, Filter, Flag, FolderOpen, Gamepad2, FolderPlus, GitBranch, GitFork, GitMerge,
  Globe, GripHorizontal, GripVertical, Hash, History, Image, ImagePlus, Images, Inbox, Info, KeyRound, Landmark, Layers, LayoutDashboard,
  LayoutGrid, Lightbulb, Link2, ListChecks, ListFilter, ListTree, LoaderCircle, Lock, Map as MapIcon, MapPin, Maximize2,
  MessageCircle, MessageSquare, MessageSquarePlus, MessagesSquare, Minimize2, Minus, Moon, Network, Package, PanelLeftClose,
  PanelLeftOpen, PanelRight, PanelRightClose, Pencil, PenLine, Pin, PinOff, Plus, Puzzle, Quote, RefreshCw, RotateCcw,
  Route, Rows3, Scissors, ScrollText, Search, Send, Settings, Share2, ShieldCheck, SlidersHorizontal, Sparkles, Sprout,
  Star, StickyNote, Sun, Table2, Tag, Target, Trash2, TriangleAlert, Undo2, Unplug, Upload, UserRound, Users, Waypoints,
  Workflow, X, ZoomIn, ZoomOut,
  ArrowLeftRight, CircleDashed, Clapperboard, FolderSearch, Footprints, Gift, Languages, UsersRound, Zap,
} from 'lucide-react';

const BUNDLED: Record<string, LucideIcon> = {
  Activity, Archive, ArrowDown, ArrowLeft, ArrowRight, ArrowUp, ArrowUpDown, Bell, BookMarked, BookOpen, Bot, Boxes,
  CalendarClock, Camera, Check, ChevronDown, ChevronLeft, ChevronRight, ChevronUp, Circle, CircleAlert, CircleCheck,
  CircleDot, CircleHelp, CircleX, Clock, Columns2, Columns3, Compass, Copy, CopyPlus, CornerDownRight, Crop, Download, Ellipsis,
  ExternalLink, Eye, EyeOff, FileDown, FileText, Filter, Flag, FolderOpen, Gamepad2, FolderPlus, GitBranch, GitFork, GitMerge,
  Globe, GripHorizontal, GripVertical, Hash, History, Image, ImagePlus, Images, Inbox, Info, KeyRound, Landmark, Layers, LayoutDashboard,
  LayoutGrid, Lightbulb, Link2, ListChecks, ListFilter, ListTree, LoaderCircle, Lock, Map: MapIcon, MapPin, Maximize2,
  MessageCircle, MessageSquare, MessageSquarePlus, MessagesSquare, Minimize2, Minus, Moon, Network, Package, PanelLeftClose,
  PanelLeftOpen, PanelRight, PanelRightClose, Pencil, PenLine, Pin, PinOff, Plus, Puzzle, Quote, RefreshCw, RotateCcw,
  Route, Rows3, Scissors, ScrollText, Search, Send, Settings, Share2, ShieldCheck, SlidersHorizontal, Sparkles, Sprout,
  Star, StickyNote, Sun, Table2, Tag, Target, Trash2, TriangleAlert, Undo2, Unplug, Upload, UserRound, Users, Waypoints,
  Workflow, X, ZoomIn, ZoomOut,
  ArrowLeftRight, CircleDashed, Clapperboard, FolderSearch, Footprints, Gift, Languages, UsersRound, Zap,
};

let everything: Promise<Record<string, unknown>> | undefined;

function useLateIcon(name: string, skip: boolean): LucideIcon | undefined {
  const [found, setFound] = useState<{ name: string; icon: LucideIcon } | undefined>();
  useEffect(() => {
    if (skip || !name) return;
    let live = true;
    everything ??= import('./allIcons.ts').then((m) => m.icons as Record<string, unknown>);
    void everything.then((all) => {
      const icon = /^[A-Z]/.test(name) ? all[name] : undefined;
      if (live && icon && typeof icon === 'object') setFound({ name, icon: icon as LucideIcon });
    }).catch(() => undefined);
    return () => { live = false; };
  }, [name, skip]);
  return found?.name === name ? found.icon : undefined;
}

export interface IconProps {
  name: string;
  /** sm = 0.875rem, md = 1rem (default), lg = 1.125rem, xl = 1.5rem */
  size?: 'sm' | 'md' | 'lg' | 'xl';
  className?: string;
}

const SIZES = { sm: '0.875rem', md: '1rem', lg: '1.125rem', xl: '1.5rem' };

/** Lucide icon by name; an unknown name shows a small circle instead of failing. */
export function Icon({ name, size = 'md', className }: IconProps) {
  const bundled = BUNDLED[name];
  const late = useLateIcon(name, !!bundled);
  const Glyph = bundled ?? late ?? Circle;
  return <Glyph size={SIZES[size]} strokeWidth={1.75} className={`ui-icon ${className ?? ''}`} aria-hidden focusable={false} />;
}
