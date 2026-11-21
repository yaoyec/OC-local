'use client'

import { useEffect, useRef, useState } from 'react'
import { ImagePlus, Pencil, Settings2, Trash2 } from 'lucide-react'
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import {
  BTN_PRIMARY,
  BTN_QUIET,
  CHIP,
  CHIP_ON,
  MENU,
  MENU_ITEM,
  MENU_ITEM_BASE,
  PAGE_TITLE,
  ROUND_CONTROL,
} from '@/lib/ui-tokens'
import { saveBlobToDisk } from '@/lib/image-service'
import type { CoverFit, Period, ProjectMeta } from '@/types'
import type { ProjectMetaPatch } from '@/features/project'
import { PeriodStrip } from './PeriodStrip'

export interface WorldHeaderProps {
  meta: ProjectMeta
  coverUrl: string | null
  periods: readonly Period[]
  save: (patch: ProjectMetaPatch) => Promise<void>
  onOpenTimeline: () => void
}

/**
 * 封面灰白渐变：顶部 = 百科卡片灰（`--oc-paper-card` #F3EFE9），
 * 底部 = 页面大片空白的白（`--oc-paper` #FEFCF8）。两个色值都走令牌，跟随主题。
 *
 * 有图时用「半透明叠加」版本：实色渐变会把图片 100% 盖住，看起来就像没显示图片。
 * 无图时用实色版本，让预留的封面区本身就是一块灰白。
 */
const GRAY_TO_WHITE =
  ' var(--oc-paper-card) 0%,' +
  ' color-mix(in srgb, var(--oc-paper-card) 60%, var(--oc-paper)) 38%,' +
  ' color-mix(in srgb, var(--oc-paper-card) 20%, var(--oc-paper)) 72%,' +
  ' var(--oc-paper) 100%)'

/**
 * 有图时的叠加：**只在底部留一层白灰保证文字可读**，上半部几乎透明。
 * 之前四段都用 0.38–0.78 的白灰，把图片压成一片中性灰，看起来就像「没显示图片」。
 */
const COVER_GRADIENT_OVER_IMAGE =
  'linear-gradient(to bottom,' +
  ' transparent 0%,' +
  ' transparent 55%,' +
  ' color-mix(in srgb, var(--oc-paper) 25%, transparent) 78%,' +
  ' color-mix(in srgb, var(--oc-paper) 72%, transparent) 100%)'

const COVER_GRADIENT_EMPTY = 'linear-gradient(to bottom,' + GRAY_TO_WHITE

const FIT_LABELS: Record<CoverFit, string> = {
  cover: '铺满',
  tile: '平铺',
}

function clampPosition(value: number): number {
  return Math.min(100, Math.max(0, Math.round(value)))
}

/**
 * 主页顶部的世界信息。
 *
 * 封面 = 一层图片（铺满 / 平铺）+ 一层灰白渐变。右上角**悬停才浮出**一枚设置按钮，
 * 点开是「选择 / 编辑 / 删除封面」菜单；编辑面板里调图片垂直焦点与铺满/平铺，即时预览。
 * 名字 / 简介就地编辑，失焦或回车才写入（笔记库模式下逐字保存会每敲一个字写一个文件）。
 */
export function WorldHeader({ meta, coverUrl, periods, save, onOpenTimeline }: WorldHeaderProps) {
  const [worldName, setWorldName] = useState(meta.worldName)
  const [tagline, setTagline] = useState(meta.tagline)
  const [menuOpen, setMenuOpen] = useState(false)
  const [editorOpen, setEditorOpen] = useState(false)
  /** 编辑面板里的草稿：不直接改库，点「保存」才落盘，取消可还原。 */
  const [draftFit, setDraftFit] = useState<CoverFit>(meta.coverFit ?? 'cover')
  const [draftPosition, setDraftPosition] = useState<number>(meta.coverPositionY ?? 50)
  /** 记录加载失败的那个 URL：blob: 封面刷新后必然失效，退回无封面形态。 */
  const [brokenCoverUrl, setBrokenCoverUrl] = useState<string | null>(null)
  const dirtyRef = useRef({ name: false, tagline: false })
  const fileRef = useRef<HTMLInputElement>(null)
  const menuRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!dirtyRef.current.name) setWorldName(meta.worldName)
    if (!dirtyRef.current.tagline) setTagline(meta.tagline)
  }, [meta.worldName, meta.tagline])

  // 点击菜单外部关闭（菜单是 portal-less 浮层，自己管命中）
  useEffect(() => {
    if (!menuOpen) return
    const onDown = (event: MouseEvent) => {
      if (menuRef.current !== null && !menuRef.current.contains(event.target as Node)) {
        setMenuOpen(false)
      }
    }
    document.addEventListener('mousedown', onDown)
    return () => document.removeEventListener('mousedown', onDown)
  }, [menuOpen])

  const commitName = () => {
    dirtyRef.current.name = false
    if (worldName !== meta.worldName) void save({ worldName })
  }
  const commitTagline = () => {
    dirtyRef.current.tagline = false
    if (tagline !== meta.tagline) void save({ tagline })
  }

  const pickFile = () => {
    setMenuOpen(false)
    if (fileRef.current === null) return
    fileRef.current.value = '' // 允许连续选同一张图
    fileRef.current.click()
  }

  const applyFile = async (file: File | undefined) => {
    if (file === undefined || !file.type.startsWith('image/')) return
    try {
      const url = await saveBlobToDisk(file, 'cover')
      // 换一张新图时回到默认呈现（铺满 + 居中）：否则沿用上张图的平铺 / 焦点设置，
      // 新图可能几乎看不见，看起来像「选了图没显示」。
      await save({ coverUrl: url, coverFit: 'cover', coverPositionY: 50 })
      setBrokenCoverUrl(null)
    } catch (error) {
      console.error('[WorldHeader] 保存封面失败:', error)
    }
  }

  const openEditor = () => {
    setDraftFit(meta.coverFit ?? 'cover')
    setDraftPosition(meta.coverPositionY ?? 50)
    setMenuOpen(false)
    setEditorOpen(true)
  }

  const saveEditor = () => {
    void save({ coverFit: draftFit, coverPositionY: clampPosition(draftPosition) })
    setEditorOpen(false)
  }

  const removeCover = () => {
    setMenuOpen(false)
    void save({ coverUrl: '' })
  }

  const title = (
    <input
      type="text"
      value={worldName}
      onChange={(event) => { dirtyRef.current.name = true; setWorldName(event.target.value) }}
      onBlur={commitName}
      onKeyDown={(event) => { if (event.key === 'Enter') event.currentTarget.blur() }}
      placeholder="未命名世界"
      aria-label="世界名称"
      // 约 8 个汉字宽：不再横跨整个页宽
      className="w-[8em] max-w-full min-w-0 bg-transparent font-serif text-2xl font-bold tracking-[-0.02em] text-ink placeholder:text-ink-faint focus:outline-none md:text-3xl"
    />
  )

  const subtitle = (
    <input
      type="text"
      value={tagline}
      onChange={(event) => { dirtyRef.current.tagline = true; setTagline(event.target.value) }}
      onBlur={commitTagline}
      onKeyDown={(event) => { if (event.key === 'Enter') event.currentTarget.blur() }}
      placeholder="一句话简介"
      aria-label="世界简介"
      className="mt-1 w-full min-w-0 bg-transparent text-sm text-ink-muted placeholder:text-ink-faint focus:outline-none"
    />
  )

  const strip = <PeriodStrip periods={periods} onOpen={onOpenTimeline} />
  const showCover = coverUrl !== null && coverUrl !== brokenCoverUrl
  // 编辑面板打开时用草稿实时预览，否则用已保存的值
  const fit = editorOpen ? draftFit : (meta.coverFit ?? 'cover')
  const positionY = editorOpen ? draftPosition : (meta.coverPositionY ?? 50)

  const imageStyle: React.CSSProperties = fit === 'tile'
    ? {
        backgroundImage: `url("${coverUrl ?? ''}")`,
        backgroundRepeat: 'repeat',
        // 平铺也要看得见：按容器宽度的一半铺，而不是原始像素尺寸
        // （大图按原始尺寸只会露出一角，容易被误认为「图没显示」）
        backgroundSize: '50% auto',
      }
    : {}

  /**
   * 右上角悬停浮出的封面设置按钮 + 下拉菜单。
   *
   * 有图 / 无图**共用同一个按钮、同一个位置**（right-4 top-4），状态切换时控件不移动、
   * 不换形态；只是菜单项按状态增减（没图时没有「编辑 / 删除」的对象）。
   */
  const coverMenu = (
    <div ref={menuRef} className="absolute right-4 top-4 z-20">
      <button
        type="button"
        onClick={() => setMenuOpen((open) => !open)}
        aria-label="封面设置"
        aria-expanded={menuOpen}
        title="封面设置"
        className={`flex h-8 w-8 items-center justify-center bg-paper/85 text-ink-muted opacity-0 backdrop-blur transition-opacity hover:text-ink group-hover/cover:opacity-100 focus:opacity-100 ${ROUND_CONTROL}`}
      >
        <Settings2 size={15} strokeWidth={2} />
      </button>
      {menuOpen ? (
        <div className={`absolute right-0 top-9 w-32 ${MENU}`}>
          <button type="button" onClick={pickFile} className={MENU_ITEM}>
            <ImagePlus size={13} strokeWidth={2} />
            选择封面
          </button>
          {showCover ? (
            <>
              <button type="button" onClick={openEditor} className={MENU_ITEM}>
                <Pencil size={13} strokeWidth={2} />
                编辑封面
              </button>
              <button type="button" onClick={removeCover} className={`${MENU_ITEM_BASE} text-error hover:bg-[var(--oc-hover)]`}>
                <Trash2 size={13} strokeWidth={2} />
                删除封面
              </button>
            </>
          ) : null}
        </div>
      ) : null}
    </div>
  )

  return (
    <>
      <input
        ref={fileRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={(event) => { void applyFile(event.target.files?.[0]) }}
      />

      {/* 封面的位置**始终预留**：有图就多一层图片，无图就是这块灰白渐变本身。
          容器 / 渐变 / 菜单 / 文字两状态共用，切图时布局不跳。
          封面区本身不可交互：换图只能走右上角菜单的「选择封面」。 */}
      <div
        className="group/cover relative aspect-[3/2] max-h-[42vh] w-full overflow-hidden bg-paper-card"
      >
        {showCover ? (
          fit === 'tile' ? (
            <div className="absolute inset-0" style={imageStyle} />
          ) : (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={coverUrl}
              alt=""
              className="absolute inset-0 h-full w-full object-cover"
              style={{ objectPosition: `50% ${positionY}%` }}
              onError={() => setBrokenCoverUrl(coverUrl)}
            />
          )
        ) : null}

        {/* 上灰下白：有图时半透明叠加（不遮住图片），无图时实色作为预留区底色 */}
        <div
          className="pointer-events-none absolute inset-0"
          style={{ background: showCover ? COVER_GRADIENT_OVER_IMAGE : COVER_GRADIENT_EMPTY }}
        />

        {/* 封面区不再整块可点：换图只能走右上角菜单的「选择封面」 */}
        {coverMenu}

        <div className="pointer-events-none absolute inset-x-0 bottom-0 z-10 px-5 pb-5 pt-16 md:px-8 md:pb-7">
          <div className="flex items-end justify-between gap-6">
            <div className="pointer-events-auto min-w-0 flex-1">
              {title}
              {subtitle}
            </div>
            <div className="pointer-events-auto">{strip}</div>
          </div>
        </div>
      </div>

      <Dialog open={editorOpen} onOpenChange={setEditorOpen}>
        <DialogContent className="max-w-sm p-5">
          <DialogHeader>
            <DialogTitle className={PAGE_TITLE}>编辑封面</DialogTitle>
          </DialogHeader>

          <div className="flex flex-col gap-1.5">
            <span className="text-[12px] text-ink-muted">显示方式</span>
            <div className="flex flex-wrap gap-1.5">
              {(['cover', 'tile'] as const).map((option) => (
                <button
                  key={option}
                  type="button"
                  onClick={() => setDraftFit(option)}
                  className={draftFit === option ? CHIP_ON : `${CHIP} transition-colors hover:text-ink`}
                >
                  {FIT_LABELS[option]}
                </button>
              ))}
            </div>
          </div>

          <div className="flex flex-col gap-1.5">
            <span className="text-[12px] text-ink-muted">
              {draftFit === 'tile' ? '铺满时可用' : '图片上下位置'}
            </span>
            <input
              type="range"
              min={0}
              max={100}
              step={1}
              value={draftPosition}
              disabled={draftFit === 'tile'}
              onChange={(event) => setDraftPosition(Number(event.target.value))}
              aria-label="图片上下位置"
              className="h-8 w-full cursor-pointer appearance-none bg-transparent disabled:opacity-40
                [&::-webkit-slider-runnable-track]:h-1 [&::-webkit-slider-runnable-track]:rounded-full [&::-webkit-slider-runnable-track]:bg-line
                [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:-mt-1 [&::-webkit-slider-thumb]:h-3.5
                [&::-webkit-slider-thumb]:w-3.5 [&::-webkit-slider-thumb]:rounded-full [&::-webkit-slider-thumb]:bg-ink-muted
                [&::-moz-range-track]:h-1 [&::-moz-range-track]:rounded-full [&::-moz-range-track]:bg-line
                [&::-moz-range-thumb]:h-3.5 [&::-moz-range-thumb]:w-3.5 [&::-moz-range-thumb]:rounded-full [&::-moz-range-thumb]:border-0 [&::-moz-range-thumb]:bg-ink-muted"
            />
            <span className="text-[11px] tabular-nums text-ink-faint">
              {draftFit === 'tile' ? '平铺无需定位' : `${clampPosition(draftPosition)}%（0 = 顶部，100 = 底部）`}
            </span>
          </div>

          <div className="flex justify-end gap-3">
            <button type="button" onClick={() => setEditorOpen(false)} className={BTN_QUIET}>
              取消
            </button>
            <button type="button" onClick={saveEditor} className={BTN_PRIMARY}>
              保存
            </button>
          </div>
        </DialogContent>
      </Dialog>
    </>
  )
}
