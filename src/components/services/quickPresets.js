import { Zap, Sparkles, Award, Globe, Shield } from 'lucide-react';

export const QUICK_PRESETS = [
  {
    id: 'fast-track',
    label: 'Fast Track (≤ 7 Days)',
    icon: Zap,
    color: '#eab308',
    bg: 'rgba(234, 179, 8, 0.1)',
    filterParams: { speed: 'Fast' },
  },
  {
    id: 'free-services',
    label: 'Zero Cost (Free)',
    icon: Sparkles,
    color: '#22c55e',
    bg: 'rgba(34, 197, 94, 0.1)',
    filterParams: { fee: 'Free' },
  },
  {
    id: 'online-only',
    label: '100% Online Application',
    icon: Globe,
    color: '#38bdf8',
    bg: 'rgba(56, 189, 248, 0.1)',
    filterParams: { mode: 'Online' },
  },
  {
    id: 'certificates',
    label: 'Essential Certificates',
    icon: Award,
    color: '#a855f7',
    bg: 'rgba(168, 85, 247, 0.1)',
    filterParams: { cat: 'Certificates' },
  },
  {
    id: 'welfare-schemes',
    label: 'Welfare & Benefits',
    icon: Shield,
    color: '#f97316',
    bg: 'rgba(249, 115, 22, 0.1)',
    filterParams: { cat: 'Social Welfare' },
  },
];
