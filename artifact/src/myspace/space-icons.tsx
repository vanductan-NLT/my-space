import {
  Aperture, BookOpen, Brain, Briefcase, Brush, Calendar, Camera, ChartColumn, Code, Coffee, Compass, Dumbbell, FileText, Flame, Folder, Gamepad2,
  Globe, GraduationCap, Heart, House, Lightbulb, Link2, ListTodo, Mail, MessageCircle, Monitor, Music, Plane, Rocket, ShieldCheck, ShoppingBag,
  Sparkles, Sprout, Star, Timer, Users, Wallet, Wrench, type LucideIcon,
} from 'lucide-react'

// Bộ biểu tượng cho ô trong Không gian (Lucide, cùng bộ với giao diện My Space).
export const ICONS: Record<string, LucideIcon> = {
  ListTodo, FileText, Brush, Timer, Dumbbell, Aperture, Folder, BookOpen, GraduationCap, Brain, Lightbulb, Sparkles, Rocket, Code, Monitor,
  ChartColumn, Briefcase, Users, MessageCircle, Mail, Calendar, Globe, Link2, Compass, Heart, Flame, Sprout, Coffee, Music, Camera, Gamepad2,
  Plane, ShoppingBag, Wallet, ShieldCheck, Wrench, House, Star,
}

export function TileIcon({ name, size = 26 }: { name: string; size?: number }) {
  const Icon = ICONS[name] ?? Folder
  return <Icon size={size} strokeWidth={1.9} aria-hidden="true" />
}
