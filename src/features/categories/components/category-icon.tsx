'use client'

import {
  Box,
  Sword,
  Shield,
  Sparkles,
  Gem,
  ScrollText,
  Package,
  Flag,
  Users,
  Calendar,
  BookOpen,
  MapPin,
  Building2,
  FlaskConical,
  Crown,
  Star,
  type LucideIcon,
} from 'lucide-react'

/**
 * 分类图标白名单 —— 只允许 lucide 图标。
 * 新建分类时从这里选；不在表里的名字一律回落 `Box`（老配置 / 手改坏值也不会崩）。
 */
const ICON_MAP: Record<string, LucideIcon> = {
  Box,
  Sword,
  Shield,
  Sparkles,
  Gem,
  ScrollText,
  Package,
  Flag,
  Users,
  Calendar,
  BookOpen,
  MapPin,
  Building2,
  FlaskConical,
  Crown,
  Star,
}

export const CATEGORY_ICON_OPTIONS: { name: string; label: string }[] = [
  { name: 'Box', label: '盒子' },
  { name: 'Sword', label: '武器' },
  { name: 'Shield', label: '防具' },
  { name: 'Sparkles', label: '技能' },
  { name: 'Gem', label: '宝物' },
  { name: 'ScrollText', label: '文书' },
  { name: 'Package', label: '物品' },
  { name: 'Flag', label: '阵营' },
  { name: 'Users', label: '组织' },
  { name: 'Calendar', label: '历法' },
  { name: 'BookOpen', label: '典籍' },
  { name: 'MapPin', label: '地点' },
  { name: 'Building2', label: '建筑' },
  { name: 'FlaskConical', label: '研究' },
  { name: 'Crown', label: '头衔' },
  { name: 'Star', label: '星标' },
]

export function CategoryIcon({
  name,
  size = 16,
  className,
}: {
  name: string
  size?: number
  className?: string
}) {
  const Icon = ICON_MAP[name] ?? Box
  return <Icon size={size} strokeWidth={2} className={className} />
}

export function isKnownCategoryIcon(name: string): boolean {
  return name in ICON_MAP
}
