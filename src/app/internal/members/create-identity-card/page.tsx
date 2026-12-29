'use client'

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { parse } from 'date-fns'
import { collection, deleteDoc, doc, getDoc, query, serverTimestamp, setDoc, writeBatch, where } from 'firebase/firestore'
import { useCollection, useDoc, useFirestore, useMemoFirebase, useUser } from '@/firebase'
import { PlaceHolderImages } from '@/lib/placeholder-images'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Loader2, Printer, Redo2, RotateCcw, Save, Search, Trash2, Undo2, Upload, UserRound, X } from 'lucide-react'
import { useToast } from '@/hooks/use-toast'
import QRCode from 'qrcode'
import styles from './identity-card.module.css'

type Side = 'front' | 'back'
type Alignment = 'left' | 'center' | 'right'
type NameCasing = 'as-entered' | 'title' | 'uppercase'
type FieldId =
  | 'photo' | 'memberId' | 'name' | 'parentName' | 'designation' | 'department'
  | 'dateOfBirth' | 'bloodGroup' | 'phone' | 'email' | 'address' | 'joiningDate'
  | 'category' | 'validity' | 'branch' | 'signature'
type ElementId = FieldId | 'logo' | 'brandName' | 'registration' | 'website' | 'brandStripe' | 'qr' | 'declaration' | 'chairmanSignature' | 'seal' | 'authorization'
type Member = Record<string, unknown> & { id: string; memberId?: string; name?: string; imageId?: string }
type Position = { x: number; y: number }
type SideStyle = { background: string; border: string; text: string; font: string; fontSize: number; spacing: number; borderWidth: number; alignment: Alignment }
type GridSettings = { visible: boolean; spacingCm: number; snap: boolean }
type ElementSettings = { width?: number; height?: number; rotation?: number; layer?: number; visible?: boolean; locked?: boolean }
type DuplicateElement = { id: string; source: ElementId; position: Position; width: number; height: number; rotation: number; layer: number; visible: boolean; locked: boolean }
type ResizeState = { element: ElementId; duplicateId?: string; corner: 'nw' | 'ne' | 'sw' | 'se'; pointerX: number; pointerY: number; x: number; y: number; width: number; height: number }
type MemberNameStyle = {
  fontFamily: string
  fontSize: number
  color: string
  bold: boolean
  italic: boolean
  alignment: Alignment
  letterSpacing: number
  lineHeight: number
  casing: NameCasing
  width: number
}
type MemberNameOverride = { style: MemberNameStyle; position: Position }
type MemberNameOverrides = Record<string, Partial<Record<Side, MemberNameOverride>>>
type Design = {
  fields: Record<Side, FieldId[]>
  positions: Record<Side, Partial<Record<ElementId, Position>>>
  elementSettings: Record<Side, Partial<Record<ElementId, ElementSettings>>>
  duplicates: Record<Side, DuplicateElement[]>
  grid: Record<Side, GridSettings>
  styles: Record<Side, SideStyle>
  memberNameStyles: Record<Side, MemberNameStyle>
  logoSize: number
  photoSize: number
  brandFontSize: number
  qrEnabled: boolean
  qrSide: Side
  qrSize: number
  qrMode: 'automatic' | 'uploaded'
  uploadedQrData: string
  uploadedQrVerified: boolean
  declarationEnabled: boolean
  declarationText: string
  declarationFontSize: number
  declarationLineSpacing: number
  declarationAlignment: Alignment
  chairmanSignatureSize: number
  sealSize: number
  authorizationAlignment: Alignment
}
type Template = { name: string; design: Design }
type CardPhotoSource = 'registry' | 'card'
type BrandAssetKey = 'chairman-signature' | 'official-seal'

const FIELD_OPTIONS: { id: FieldId; label: string; keys: string[] }[] = [
  { id: 'photo', label: 'Member Photograph', keys: ['imageId', 'photo', 'photoUrl', 'imageUrl'] },
  { id: 'memberId', label: 'Member ID', keys: ['memberId'] },
  { id: 'name', label: 'Full Name', keys: ['name'] },
  { id: 'parentName', label: "Father's / Mother's Name", keys: ['fatherName', 'fathersName', 'motherName', 'mothersName', 'parentName'] },
  { id: 'designation', label: 'Designation', keys: ['designation'] },
  { id: 'department', label: 'Department', keys: ['department', 'committee'] },
  { id: 'dateOfBirth', label: 'Date of Birth', keys: ['dateOfBirth', 'dob', 'birthDate'] },
  { id: 'bloodGroup', label: 'Blood Group', keys: ['bloodGroup'] },
  { id: 'phone', label: 'Mobile Number', keys: ['phone', 'mobile', 'mobileNumber'] },
  { id: 'email', label: 'Email Address', keys: ['email'] },
  { id: 'address', label: 'Residential Address', keys: ['address', 'postOffice', 'policeStation', 'pinCode'] },
  { id: 'joiningDate', label: 'Joining Date', keys: ['joiningDate'] },
  { id: 'category', label: 'Membership Category', keys: ['designationCategory', 'membershipCategory', 'category'] },
  { id: 'validity', label: 'Membership Validity', keys: ['expiryDate', 'validity'] },
  { id: 'branch', label: 'Branch / District', keys: ['districtName', 'branch', 'stateName', 'level'] },
  { id: 'signature', label: 'Signature', keys: ['signature', 'signatureUrl'] },
]
const ELEMENT_IDS: ElementId[] = [
  ...FIELD_OPTIONS.map(field => field.id),
  'logo', 'brandName', 'registration', 'website', 'brandStripe', 'qr',
  'declaration', 'chairmanSignature', 'seal', 'authorization',
]

const DEFAULT_DECLARATION = `DECLARATION

This Identity Card is the official identification document of Human Rights Affairs Trust. The holder is recognized as a registered member/authorized representative of the Trust, subject to the applicable membership terms and conditions.

This card is non-transferable and must be produced whenever required by an authorized representative of the Trust. If found, please return it to the issuing authority.`

const NAME_FONT_FAMILIES = ['Arial', 'Georgia', 'Verdana', 'Tahoma', 'Courier New']
const NAME_COLOR_PRESETS = ['#10213b', '#001f54', '#c91010', '#b8860b', '#ffffff']
const DEFAULT_MEMBER_NAME_STYLES: Record<Side, MemberNameStyle> = {
  front: {
    fontFamily: 'Arial',
    fontSize: 12,
    color: '#10213b',
    bold: true,
    italic: false,
    alignment: 'left',
    letterSpacing: 0,
    lineHeight: 1.1,
    casing: 'title',
    width: 52,
  },
  back: {
    fontFamily: 'Arial',
    fontSize: 10,
    color: '#10213b',
    bold: true,
    italic: false,
    alignment: 'left',
    letterSpacing: 0,
    lineHeight: 1.1,
    casing: 'title',
    width: 60,
  },
}

const DEFAULT_DESIGN: Design = {
  fields: {
    front: ['photo', 'memberId', 'name', 'designation', 'category'],
    back: ['address', 'phone', 'joiningDate', 'validity'],
  },
  positions: {
    front: {
      logo: { x: 2, y: 3 }, brandName: { x: 19, y: 4 }, registration: { x: 19, y: 12 },
      website: { x: 67, y: 96 }, brandStripe: { x: 0, y: 0 }, qr: { x: 77, y: 59 },
      name: { x: 32, y: 42 },
    },
    back: {
      logo: { x: 2, y: 3 },
      brandName: { x: 19, y: 4 },
      registration: { x: 19, y: 12 },
      website: { x: 67, y: 96 },
      brandStripe: { x: 0, y: 0 },
      qr: { x: 77, y: 59 },
      name: { x: 4, y: 17 },
      declaration: { x: 4, y: 23 },
      chairmanSignature: { x: 4, y: 79 },
      seal: { x: 40, y: 75 },
      authorization: { x: 57, y: 82 },
      address: { x: 4, y: 63 },
      phone: { x: 4, y: 69 },
      joiningDate: { x: 35, y: 69 },
      validity: { x: 66, y: 69 },
    },
  },
  elementSettings: { front: {}, back: {} },
  duplicates: { front: [], back: [] },
  grid: {
    front: { visible: false, spacingCm: 0.2, snap: false },
    back: { visible: false, spacingCm: 0.2, snap: false },
  },
  styles: {
    front: { background: '#ffffff', border: '#c91010', text: '#10213b', font: 'Arial', fontSize: 10, spacing: 1, borderWidth: 1, alignment: 'left' },
    back: { background: '#f8fafc', border: '#001f54', text: '#10213b', font: 'Arial', fontSize: 9, spacing: 1, borderWidth: 1, alignment: 'left' },
  },
  memberNameStyles: DEFAULT_MEMBER_NAME_STYLES,
  logoSize: 13,
  photoSize: 19,
  brandFontSize: 13,
  qrEnabled: true,
  qrSide: 'front',
  qrSize: 20,
  qrMode: 'automatic',
  uploadedQrData: '',
  uploadedQrVerified: false,
  declarationEnabled: true,
  declarationText: DEFAULT_DECLARATION,
  declarationFontSize: 5.5,
  declarationLineSpacing: 1.2,
  declarationAlignment: 'left',
  chairmanSignatureSize: 31,
  sealSize: 13,
  authorizationAlignment: 'center',
}

const TEMPLATE_STORAGE_KEY = 'hrat_identity_card_templates_v1'
const DESIGN_STORAGE_KEY = 'hrat_identity_card_design_v1'
const MEMBER_NAME_OVERRIDES_STORAGE_KEY = 'hrat_identity_card_member_name_overrides_v1'
const ROOT_ADMIN_EMAIL = 'deydhritiman@gmail.com'

function isPosition(value: unknown): value is Position {
  return Boolean(value && typeof value === 'object' && 'x' in value && 'y' in value)
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value && typeof value === 'object' && !Array.isArray(value))
}

function normalizeMemberNameStyle(value: unknown, fallback: MemberNameStyle): MemberNameStyle {
  const candidate = isRecord(value) ? value : {}
  const alignment = candidate.alignment === 'center' || candidate.alignment === 'right' ? candidate.alignment : 'left'
  const casing: NameCasing = candidate.casing === 'as-entered' || candidate.casing === 'title' || candidate.casing === 'uppercase'
    ? candidate.casing
    : fallback.casing
  const numeric = (key: string, defaultValue: number, min: number, max: number) => {
    const raw = candidate[key]
    return typeof raw === 'number' && Number.isFinite(raw) ? Math.min(max, Math.max(min, raw)) : defaultValue
  }
  return {
    fontFamily: typeof candidate.fontFamily === 'string' && NAME_FONT_FAMILIES.includes(candidate.fontFamily) ? candidate.fontFamily : fallback.fontFamily,
    fontSize: numeric('fontSize', fallback.fontSize, 5, 24),
    color: typeof candidate.color === 'string' && /^#[0-9a-f]{6}$/i.test(candidate.color) ? candidate.color : fallback.color,
    bold: typeof candidate.bold === 'boolean' ? candidate.bold : fallback.bold,
    italic: typeof candidate.italic === 'boolean' ? candidate.italic : fallback.italic,
    alignment,
    letterSpacing: numeric('letterSpacing', fallback.letterSpacing, -1, 4),
    lineHeight: numeric('lineHeight', fallback.lineHeight, 0.8, 2),
    casing,
    width: numeric('width', fallback.width, 20, 92),
  }
}

function estimatedNameHeightPercent(style: MemberNameStyle, name: string, labelFontSize: number): number {
  const cardWidth = 85.6 * 96 / 2.54
  const cardHeight = 54 * 96 / 2.54
  const availableWidth = cardWidth * style.width / 100
  const estimatedCharacterWidth = Math.max(style.fontSize * 0.55, style.fontSize * 0.75 + style.letterSpacing)
  const lines = Math.max(1, Math.ceil([...name].length * estimatedCharacterWidth / availableWidth))
  const estimatedHeight = labelFontSize * 0.8 + (lines * style.fontSize * style.lineHeight) + 2
  return Math.min(96, (estimatedHeight / cardHeight) * 100 + 1)
}

function clampNamePosition(position: Position, style: MemberNameStyle, name: string, labelFontSize: number): Position {
  const maxX = Math.max(0, 99 - style.width)
  const maxY = Math.max(0, 100 - estimatedNameHeightPercent(style, name, labelFontSize))
  return {
    x: Math.min(maxX, Math.max(0, Number.isFinite(position.x) ? position.x : 0)),
    y: Math.min(maxY, Math.max(0, Number.isFinite(position.y) ? position.y : 0)),
  }
}

function fittedMemberNameFontSize(style: MemberNameStyle, name: string, top: number, labelFontSize: number): number {
  const cardWidth = 85.6 * 96 / 2.54
  const cardHeight = 54 * 96 / 2.54
  const availableWidth = cardWidth * style.width / 100
  const availableHeight = cardHeight * (100 - top) / 100 - (labelFontSize * 0.8) - 2
  let fontSize = style.fontSize
  while (fontSize > 5) {
    const characterWidth = Math.max(fontSize * 0.55, fontSize * 0.75 + style.letterSpacing)
    const lines = Math.max(1, Math.ceil([...name].length * characterWidth / availableWidth))
    if (lines * fontSize * style.lineHeight <= availableHeight) break
    fontSize = Math.max(5, fontSize - 0.5)
  }
  return fontSize
}

function memberNameTextStyle(style: MemberNameStyle, name: string, top: number, labelFontSize: number): React.CSSProperties {
  return {
    display: 'block',
    color: style.color,
    fontFamily: style.fontFamily,
    fontSize: `${fittedMemberNameFontSize(style, name, top, labelFontSize)}px`,
    fontWeight: style.bold ? 700 : 400,
    fontStyle: style.italic ? 'italic' : 'normal',
    textAlign: style.alignment,
    letterSpacing: `${style.letterSpacing}px`,
    lineHeight: style.lineHeight,
    textTransform: 'none',
    whiteSpace: 'normal',
    overflowWrap: 'anywhere',
  }
}

function formatMemberName(name: string, casing: NameCasing): string {
  if (casing === 'uppercase') return name.toLocaleUpperCase()
  if (casing === 'title') {
    return name.toLocaleLowerCase().replace(/(^|[\s'’-])([a-z])/gi, (_, separator: string, letter: string) => separator + letter.toLocaleUpperCase())
  }
  return name
}

function normalizedMemberNameOverrides(value: unknown): MemberNameOverrides {
  if (!isRecord(value)) return {}
  const result: MemberNameOverrides = {}
  for (const [memberId, rawSides] of Object.entries(value)) {
    if (!isRecord(rawSides)) continue
    const sides: Partial<Record<Side, MemberNameOverride>> = {}
    for (const side of ['front', 'back'] as Side[]) {
      const rawOverride = rawSides[side]
      if (!isRecord(rawOverride) || !isPosition(rawOverride.position)) continue
      const style = normalizeMemberNameStyle(rawOverride.style, DEFAULT_MEMBER_NAME_STYLES[side])
      sides[side] = {
        style,
        position: clampNamePosition(rawOverride.position, style, '', 10),
      }
    }
    if (sides.front || sides.back) result[memberId] = sides
  }
  return result
}

function textValue(value: unknown): string {
  if (typeof value === 'string') return value.trim()
  if (typeof value === 'number') return String(value)
  if (value && typeof value === 'object' && 'toDate' in value && typeof (value as { toDate?: unknown }).toDate === 'function') {
    return (value as { toDate: () => Date }).toDate().toLocaleDateString()
  }
  return ''
}

function memberValue(member: Member, fieldId: FieldId): string {
  const field = FIELD_OPTIONS.find(option => option.id === fieldId)
  if (!field || fieldId === 'photo' || fieldId === 'signature') return ''
  if (fieldId === 'address') {
    return ['address', 'postOffice', 'policeStation', 'pinCode']
      .map(key => textValue(member[key]))
      .filter(Boolean)
      .join(', ')
  }
  if (fieldId === 'branch') {
    return [member.districtName, member.stateName, member.level].map(textValue).filter(Boolean).join(' / ')
  }
  for (const key of field.keys) {
    const value = textValue(member[key])
    if (value) return value
  }
  return ''
}

function memberImage(member: Member): string {
  const image = typeof member.imageId === 'string' ? member.imageId : ''
  if (/^(data:image\/|https?:\/\/|\/)/i.test(image)) return image
  return PlaceHolderImages.find(item => item.id === image)?.imageUrl || ''
}

function expiryDateForVerification(value: unknown): string {
  if (value && typeof value === 'object' && 'toDate' in value && typeof (value as { toDate?: unknown }).toDate === 'function') {
    return (value as { toDate: () => Date }).toDate().toISOString()
  }
  const raw = textValue(value)
  const nativeDate = new Date(raw)
  const parsed = Number.isNaN(nativeDate.getTime()) ? parse(raw, 'PPP', new Date()) : nativeDate
  return Number.isNaN(parsed.getTime()) ? raw : parsed.toISOString()
}

function parseExpiryDate(value: string): Date {
  const nativeDate = new Date(value)
  return Number.isNaN(nativeDate.getTime()) ? parse(value, 'PPP', new Date()) : nativeDate
}

function normalizedDesign(value: unknown): Design {
  if (!value || typeof value !== 'object') return DEFAULT_DESIGN
  const candidate = value as Partial<Design>
  const validFields = (side: Side) => Array.isArray(candidate.fields?.[side])
    ? candidate.fields[side]!.filter((id): id is FieldId => FIELD_OPTIONS.some(field => field.id === id))
    : DEFAULT_DESIGN.fields[side]
  const validStyle = (side: Side): SideStyle => {
    const style = candidate.styles?.[side]
    return {
      ...DEFAULT_DESIGN.styles[side],
      ...(style || {}),
      fontSize: Number.isFinite(style?.fontSize) ? Math.min(20, Math.max(6, style!.fontSize)) : DEFAULT_DESIGN.styles[side].fontSize,
      spacing: Number.isFinite(style?.spacing) ? Math.min(2, Math.max(0.6, style!.spacing)) : 1,
      borderWidth: Number.isFinite(style?.borderWidth) ? Math.min(4, Math.max(0, style!.borderWidth)) : 1,
      alignment: style?.alignment === 'center' || style?.alignment === 'right' ? style.alignment : 'left',
    }
  }
  const memberNameStyles: Record<Side, MemberNameStyle> = {
    front: normalizeMemberNameStyle(candidate.memberNameStyles?.front, DEFAULT_MEMBER_NAME_STYLES.front),
    back: normalizeMemberNameStyle(candidate.memberNameStyles?.back, DEFAULT_MEMBER_NAME_STYLES.back),
  }
  const validPositions = (side: Side) => {
    const positions = candidate.positions?.[side] || DEFAULT_DESIGN.positions[side]
    return {
      ...positions,
      name: clampNamePosition(
        isPosition(positions.name) ? positions.name : DEFAULT_DESIGN.positions[side].name || { x: 4, y: 17 },
        memberNameStyles[side],
        '',
        validStyle(side).fontSize,
      ),
    }
  }
  const validElementSettings = (side: Side): Partial<Record<ElementId, ElementSettings>> => {
    const raw = candidate.elementSettings?.[side]
    if (!isRecord(raw)) return {}
    const result: Partial<Record<ElementId, ElementSettings>> = {}
    for (const element of ELEMENT_IDS) {
      const settings = raw[element]
      if (!isRecord(settings)) continue
      const numeric = (key: 'width' | 'height' | 'rotation' | 'layer', min: number, max: number) => {
        const value = settings[key]
        return typeof value === 'number' && Number.isFinite(value) ? Math.min(max, Math.max(min, value)) : undefined
      }
      result[element] = {
        width: numeric('width', 0, 100),
        height: numeric('height', 0, 100),
        rotation: numeric('rotation', -180, 180),
        layer: numeric('layer', -10, 20),
        visible: typeof settings.visible === 'boolean' ? settings.visible : true,
        locked: settings.locked === true,
      }
    }
    return result
  }
  const validGrid = (side: Side): GridSettings => {
    const grid = candidate.grid?.[side]
    return {
      visible: isRecord(grid) ? grid.visible === true : DEFAULT_DESIGN.grid[side].visible,
      spacingCm: isRecord(grid) && typeof grid.spacingCm === 'number' && Number.isFinite(grid.spacingCm)
        ? Math.min(1, Math.max(0.1, grid.spacingCm))
        : DEFAULT_DESIGN.grid[side].spacingCm,
      snap: isRecord(grid) ? grid.snap === true : DEFAULT_DESIGN.grid[side].snap,
    }
  }
  const validDuplicates = (side: Side): DuplicateElement[] => {
    const duplicates = candidate.duplicates?.[side]
    if (!Array.isArray(duplicates)) return []
    return duplicates.filter((item): item is DuplicateElement =>
      isRecord(item) &&
      typeof item.id === 'string' &&
      ELEMENT_IDS.includes(item.source as ElementId) &&
      isPosition(item.position) &&
      typeof item.width === 'number' && Number.isFinite(item.width) &&
      typeof item.height === 'number' && Number.isFinite(item.height) &&
      typeof item.rotation === 'number' && Number.isFinite(item.rotation) &&
      typeof item.layer === 'number' && Number.isFinite(item.layer),
    ).map(item => ({
      ...item,
      width: Math.min(100, Math.max(3, item.width)),
      height: Math.min(100, Math.max(3, item.height)),
      rotation: Math.min(180, Math.max(-180, item.rotation)),
      layer: Math.min(20, Math.max(-10, item.layer)),
      visible: item.visible !== false,
      locked: item.locked === true,
      position: {
        x: Math.min(97, Math.max(0, item.position.x)),
        y: Math.min(97, Math.max(0, item.position.y)),
      },
    }))
  }
  const uploadedQrData = typeof candidate.uploadedQrData === 'string' &&
    candidate.uploadedQrData.length <= 800000 &&
    /^data:image\/(?:png|jpeg|webp);base64,/i.test(candidate.uploadedQrData)
    ? candidate.uploadedQrData
    : ''
  return {
    fields: { front: validFields('front'), back: validFields('back') },
    positions: { front: validPositions('front'), back: validPositions('back') },
    elementSettings: { front: validElementSettings('front'), back: validElementSettings('back') },
    duplicates: { front: validDuplicates('front'), back: validDuplicates('back') },
    grid: { front: validGrid('front'), back: validGrid('back') },
    styles: { front: validStyle('front'), back: validStyle('back') },
    memberNameStyles,
    logoSize: Number.isFinite(candidate.logoSize) ? Math.min(22, Math.max(7, candidate.logoSize!)) : DEFAULT_DESIGN.logoSize,
    photoSize: Number.isFinite(candidate.photoSize) ? Math.min(29, Math.max(10, candidate.photoSize!)) : DEFAULT_DESIGN.photoSize,
    brandFontSize: Number.isFinite(candidate.brandFontSize) ? Math.min(20, Math.max(7, candidate.brandFontSize!)) : DEFAULT_DESIGN.brandFontSize,
    qrEnabled: candidate.qrEnabled !== false,
    qrSide: candidate.qrSide === 'back' ? 'back' : 'front',
    qrSize: Number.isFinite(candidate.qrSize) ? Math.min(30, Math.max(16, candidate.qrSize!)) : DEFAULT_DESIGN.qrSize,
    qrMode: candidate.qrMode === 'uploaded' && uploadedQrData ? 'uploaded' : 'automatic',
    uploadedQrData,
    uploadedQrVerified: false,
    declarationEnabled: candidate.declarationEnabled !== false,
    declarationText: typeof candidate.declarationText === 'string' ? candidate.declarationText.slice(0, 500) : DEFAULT_DECLARATION,
    declarationFontSize: Number.isFinite(candidate.declarationFontSize) ? Math.min(7, Math.max(5, candidate.declarationFontSize!)) : DEFAULT_DESIGN.declarationFontSize,
    declarationLineSpacing: Number.isFinite(candidate.declarationLineSpacing) ? Math.min(1.4, Math.max(1, candidate.declarationLineSpacing!)) : DEFAULT_DESIGN.declarationLineSpacing,
    declarationAlignment: candidate.declarationAlignment === 'center' || candidate.declarationAlignment === 'right' ? candidate.declarationAlignment : 'left',
    chairmanSignatureSize: Number.isFinite(candidate.chairmanSignatureSize) ? Math.min(40, Math.max(16, candidate.chairmanSignatureSize!)) : DEFAULT_DESIGN.chairmanSignatureSize,
    sealSize: Number.isFinite(candidate.sealSize) ? Math.min(22, Math.max(8, candidate.sealSize!)) : DEFAULT_DESIGN.sealSize,
    authorizationAlignment: candidate.authorizationAlignment === 'left' || candidate.authorizationAlignment === 'right' ? candidate.authorizationAlignment : 'center',
  }
}

function verificationStatus(member: Member): 'Active' | 'Expired' | 'Inactive' | 'Unknown' {
  const status = textValue(member.status).toLowerCase()
  if (status === 'expired') return 'Expired'
  if (['inactive', 'terminated', 'suspended', 'cancelled'].includes(status)) return 'Inactive'
  const rawExpiry = member.expiryDate
  const expiry = rawExpiry && typeof rawExpiry === 'object' && 'toDate' in rawExpiry && typeof (rawExpiry as { toDate?: unknown }).toDate === 'function'
    ? (rawExpiry as { toDate: () => Date }).toDate()
    : parseExpiryDate(textValue(rawExpiry))
  if (!Number.isNaN(expiry.getTime())) {
    expiry.setHours(23, 59, 59, 999)
    if (expiry < new Date()) return 'Expired'
  }
  if (status === 'active') return 'Active'
  return 'Unknown'
}

function createVerificationToken(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(32))
  return Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('')
}

async function encodeBrandAsset(file: File): Promise<{ imageData: string; contentType: string }> {
  const allowedTypes = ['image/jpeg', 'image/png', 'image/webp']
  if (!allowedTypes.includes(file.type) && !/\.(jpe?g|png|webp)$/i.test(file.name)) {
    throw new Error('Choose a JPG, JPEG, PNG, or WEBP image.')
  }
  if (file.size > 12 * 1024 * 1024) throw new Error('Choose an image smaller than 12 MB.')

  const source = URL.createObjectURL(file)
  try {
    const image = new Image()
    await new Promise<void>((resolve, reject) => {
      image.onload = () => resolve()
      image.onerror = () => reject(new Error('The selected image could not be decoded.'))
      image.src = source
    })
    for (const maximumDimension of [720, 520, 360, 240]) {
      const scale = Math.min(1, maximumDimension / Math.max(image.naturalWidth, image.naturalHeight))
      const canvas = document.createElement('canvas')
      canvas.width = Math.max(1, Math.round(image.naturalWidth * scale))
      canvas.height = Math.max(1, Math.round(image.naturalHeight * scale))
      const context = canvas.getContext('2d')
      if (!context) throw new Error('Image processing is unavailable in this browser.')
      context.drawImage(image, 0, 0, canvas.width, canvas.height)

      let imageData = canvas.toDataURL('image/webp', 0.88)
      if (!imageData.startsWith('data:image/webp,')) imageData = canvas.toDataURL('image/png')
      if (imageData.length > 800000 && imageData.startsWith('data:image/webp,')) {
        for (const quality of [0.72, 0.58, 0.44]) {
          imageData = canvas.toDataURL('image/webp', quality)
          if (imageData.length <= 800000) break
        }
      }
      if (imageData.length <= 800000) {
        return {
          imageData,
          contentType: imageData.startsWith('data:image/webp,') ? 'image/webp' : 'image/png',
        }
      }
    }
    throw new Error('This image is too large to store securely. Choose a simpler or smaller image.')
  } finally {
    URL.revokeObjectURL(source)
  }
}

async function validateMembershipQrImage(image: HTMLImageElement): Promise<boolean> {
  type DetectedValue = { rawValue: string }
  type Detector = { detect(source: CanvasImageSource): Promise<DetectedValue[]> }
  type DetectorConstructor = new (options: { formats: string[] }) => Detector
  const detectorConstructor = (window as Window & { BarcodeDetector?: DetectorConstructor }).BarcodeDetector
  if (!detectorConstructor) return false
  try {
    const detector = new detectorConstructor({ formats: ['qr_code'] })
    const detected = await detector.detect(image)
    return detected.some(({ rawValue }) => {
      try {
        const url = new URL(rawValue)
        return url.protocol === 'https:' &&
          ['humanrightsaffairs.org', 'www.humanrightsaffairs.org'].includes(url.hostname.toLowerCase()) &&
          /^\/verify-membership\/[a-f0-9]{64}\/?$/i.test(url.pathname)
      } catch {
        return false
      }
    })
  } catch (error) {
    console.warn('Uploaded QR code could not be decoded for verification.', error)
    return false
  }
}

function defaultPosition(side: Side, field: FieldId, index: number): Position {
  if (field === 'photo' || field === 'signature') return { x: field === 'photo' ? 5 : 73, y: field === 'photo' ? 32 : 78 }
  if (side === 'front') {
    const known: Partial<Record<FieldId, Position>> = {
      memberId: { x: 32, y: 29 }, name: { x: 32, y: 42 }, designation: { x: 32, y: 56 },
      category: { x: 32, y: 68 }, department: { x: 32, y: 79 },
    }
    return known[field] || { x: 7, y: 26 + index * 11 }
  }
  return { x: 8, y: 27 + index * 12 }
}

export default function CreateIdentityCardPage() {
  const router = useRouter()
  const db = useFirestore()
  const { user, loading: authLoading } = useUser()
  const { toast } = useToast()
  const [side, setSide] = useState<Side>('front')
  const [search, setSearch] = useState('')
  const [selectedIds, setSelectedIds] = useState<string[]>([])
  const [design, setDesign] = useState<Design>(DEFAULT_DESIGN)
  const [memberNameOverrides, setMemberNameOverrides] = useState<MemberNameOverrides>({})
  const [memberNameOverridesReady, setMemberNameOverridesReady] = useState(false)
  const [nameFontSizeInput, setNameFontSizeInput] = useState('')
  const [nameColorInput, setNameColorInput] = useState('')
  const [templates, setTemplates] = useState<Template[]>([])
  const [templateName, setTemplateName] = useState('')
  const [activeTemplate, setActiveTemplate] = useState('')
  const [draggedField, setDraggedField] = useState<FieldId | null>(null)
  const [movingElement, setMovingElement] = useState<ElementId | null>(null)
  const [selectedElement, setSelectedElement] = useState<ElementId | null>(null)
  const [selectedDuplicateId, setSelectedDuplicateId] = useState<string | null>(null)
  const [movingDuplicateId, setMovingDuplicateId] = useState<string | null>(null)
  const [resizeState, setResizeState] = useState<ResizeState | null>(null)
  const [alignmentGuides, setAlignmentGuides] = useState<{ x: number | null; y: number | null }>({ x: null, y: null })
  const [qrUploading, setQrUploading] = useState(false)
  const [cardPhotos, setCardPhotos] = useState<Record<string, string>>({})
  const [photoSourceByMember, setPhotoSourceByMember] = useState<Record<string, CardPhotoSource>>({})
  const [photosLoading, setPhotosLoading] = useState(false)
  const [photoUploading, setPhotoUploading] = useState(false)
  const [cropSource, setCropSource] = useState('')
  const [cropFile, setCropFile] = useState<File | null>(null)
  const [cropImageReady, setCropImageReady] = useState(false)
  const [cropX, setCropX] = useState(50)
  const [cropY, setCropY] = useState(50)
  const [cropZoom, setCropZoom] = useState(1)
  const [qrTokens, setQrTokens] = useState<Record<string, string>>({})
  const [qrImages, setQrImages] = useState<Record<string, string>>({})
  const [qrPreparing, setQrPreparing] = useState(false)
  const [brandAssetUploading, setBrandAssetUploading] = useState<BrandAssetKey | null>(null)
  const [historyVersion, setHistoryVersion] = useState(0)
  const designRef = useRef<Design>(DEFAULT_DESIGN)
  const photoInputRef = useRef<HTMLInputElement>(null)
  const qrInputRef = useRef<HTMLInputElement>(null)
  const signatureInputRef = useRef<HTMLInputElement>(null)
  const sealInputRef = useRef<HTMLInputElement>(null)
  const tokenPromisesRef = useRef(new Map<string, Promise<string>>())
  const undoStackRef = useRef<Design[]>([])
  const redoStackRef = useRef<Design[]>([])
  const historyGroupRef = useRef(false)
  const pointerOffsetRef = useRef({ x: 0, y: 0 })
  const cardRef = useRef<HTMLDivElement>(null)
  const pageRef = useRef<HTMLElement>(null)
  const email = user?.email?.trim().toLowerCase()
  const isRoot = email === ROOT_ADMIN_EMAIL

  useEffect(() => {
    designRef.current = design
  }, [design])

  const userDocRef = useMemoFirebase(() => {
    if (!db || !email) return null
    return doc(db, 'users', email)
  }, [db, email])
  const userDoc = useDoc(userDocRef)
  const permissionLoading = !isRoot && userDoc.loading
  const permitted = isRoot || userDoc.data?.permissions?.members === true
  const signatureAssetRef = useMemoFirebase(() => {
    if (!db || !user || permissionLoading || !permitted) return null
    return doc(db, 'identityCardBrandAssets', 'chairman-signature')
  }, [db, user, permissionLoading, permitted])
  const sealAssetRef = useMemoFirebase(() => {
    if (!db || !user || permissionLoading || !permitted) return null
    return doc(db, 'identityCardBrandAssets', 'official-seal')
  }, [db, user, permissionLoading, permitted])
  const signatureAssetSnapshot = useDoc(signatureAssetRef)
  const sealAssetSnapshot = useDoc(sealAssetRef)
  const chairmanSignature = typeof signatureAssetSnapshot.data?.imageData === 'string' ? signatureAssetSnapshot.data.imageData : ''
  const officialSeal = typeof sealAssetSnapshot.data?.imageData === 'string' ? sealAssetSnapshot.data.imageData : ''

  useEffect(() => {
    if (!authLoading && !user) router.replace('/internal/login')
    if (!authLoading && user && !permissionLoading && !permitted) router.replace('/internal/public-view')
  }, [authLoading, user, permissionLoading, permitted, router])

  useEffect(() => {
    const ancestors: HTMLElement[] = []
    let node = pageRef.current?.parentElement
    while (node && node !== document.body) {
      node.classList.add(styles.printAncestor)
      ancestors.push(node)
      node = node.parentElement
    }
    return () => ancestors.forEach(ancestor => ancestor.classList.remove(styles.printAncestor))
  }, [authLoading, permissionLoading, permitted, user])

  const membersQuery = useMemoFirebase(() => {
    if (!db || !user || permissionLoading || !permitted) return null
    const profiles = collection(db, 'memberProfiles')
    return isRoot ? query(profiles) : query(profiles, where('sensitiveDataMigrated', '==', true))
  }, [db, user, permissionLoading, permitted, isRoot])
  const { data: memberData, loading: membersLoading, error: membersError } = useCollection(membersQuery)
  const members = useMemo<Member[]>(() =>
    (memberData || []).map(member => ({ ...member, id: String(member.id || '') })),
    [memberData],
  )

  useEffect(() => {
    try {
      const savedDesign = localStorage.getItem(DESIGN_STORAGE_KEY)
      if (savedDesign) setDesign(normalizedDesign(JSON.parse(savedDesign)))
      const savedTemplates = localStorage.getItem(TEMPLATE_STORAGE_KEY)
      if (savedTemplates) setTemplates(JSON.parse(savedTemplates) as Template[])
      const savedNameOverrides = localStorage.getItem(MEMBER_NAME_OVERRIDES_STORAGE_KEY)
      if (savedNameOverrides) setMemberNameOverrides(normalizedMemberNameOverrides(JSON.parse(savedNameOverrides)))
    } catch (error) {
      console.error('Unable to load saved identity card configuration.', error)
      toast({ variant: 'destructive', title: 'Saved designs could not be loaded' })
    } finally {
      setMemberNameOverridesReady(true)
    }
  }, [toast])

  useEffect(() => {
    if (!memberNameOverridesReady) return
    try {
      localStorage.setItem(MEMBER_NAME_OVERRIDES_STORAGE_KEY, JSON.stringify(memberNameOverrides))
    } catch (error) {
      console.error('Unable to save per-member name typography.', error)
      toast({ variant: 'destructive', title: 'Member-specific name styling could not be saved' })
    }
  }, [memberNameOverrides, memberNameOverridesReady, toast])

  useEffect(() => {
    if (!design.uploadedQrData) return
    let cancelled = false
    const image = new Image()
    image.onload = () => {
      void validateMembershipQrImage(image).then(verified => {
        if (cancelled) return
        setDesign(current => current.uploadedQrData === design.uploadedQrData
          ? { ...current, uploadedQrVerified: verified }
          : current)
      })
    }
    image.onerror = () => {
      if (!cancelled) toast({ variant: 'destructive', title: 'Saved QR image could not be verified' })
    }
    image.src = design.uploadedQrData
    return () => { cancelled = true }
  }, [design.uploadedQrData, toast])

  useEffect(() => {
    if (membersError) toast({ variant: 'destructive', title: 'Unable to load Members Registry', description: 'Check your member access or Firestore permissions.' })
  }, [membersError, toast])

  const filteredMembers = useMemo(() => {
    const term = search.trim().toLowerCase()
    if (!term) return members.slice(0, 100)
    return members.filter(member =>
      (member.name || '').toLowerCase().includes(term) ||
      (member.memberId || '').toLowerCase().includes(term)
    ).slice(0, 100)
  }, [members, search])

  const selectedMembers = useMemo(() => selectedIds
    .map(id => members.find(member => member.id === id))
    .filter((member): member is Member => Boolean(member)), [members, selectedIds])
  const activeMember = selectedMembers[0]
  const currentStyle = design.styles[side]
  const nameStyleFor = (targetSide: Side, memberId?: string) =>
    (memberId ? memberNameOverrides[memberId]?.[targetSide]?.style : undefined) || design.memberNameStyles[targetSide]
  const namePositionFor = (targetSide: Side, memberId?: string) => {
    const style = nameStyleFor(targetSide, memberId)
    const stored = memberId ? memberNameOverrides[memberId]?.[targetSide]?.position : undefined
    const fallback = design.positions[targetSide].name || defaultPosition(targetSide, 'name', 0)
    return clampNamePosition(stored || fallback, style, memberId ? members.find(member => member.id === memberId)?.name || '' : '', design.styles[targetSide].fontSize)
  }
  const currentNameStyle = nameStyleFor(side, activeMember?.id)
  const currentNamePosition = namePositionFor(side, activeMember?.id)
  const hasMemberNameOverride = Boolean(activeMember && memberNameOverrides[activeMember.id]?.[side])
  const currentNameMaxX = Math.max(0, 99 - currentNameStyle.width)
  const currentNameMaxY = Math.max(0, 100 - estimatedNameHeightPercent(currentNameStyle, activeMember?.name || '', currentStyle.fontSize))

  useEffect(() => {
    setNameFontSizeInput(String(currentNameStyle.fontSize))
    setNameColorInput(currentNameStyle.color)
  }, [side, activeMember?.id, currentNameStyle.fontSize, currentNameStyle.color, hasMemberNameOverride])

  useEffect(() => {
    let cancelled = false
    if (!db || !user || selectedIds.length === 0) {
      setPhotosLoading(false)
      return
    }

    setPhotosLoading(true)
    Promise.all(selectedIds.map(async id => {
      const photoSnapshot = await getDoc(doc(db, 'memberCardPhotos', id))
      const photoData = photoSnapshot.data()?.photoData
      return [id, typeof photoData === 'string' ? photoData : ''] as const
    })).then(entries => {
      if (cancelled) return
      setCardPhotos(current => ({ ...current, ...Object.fromEntries(entries) }))
    }).catch(error => {
      console.error('Unable to load card-specific member photographs.', error)
      if (!cancelled) toast({ variant: 'destructive', title: 'Card photographs could not be loaded', description: 'Check your member access and Firestore permissions.' })
    }).finally(() => {
      if (!cancelled) setPhotosLoading(false)
    })
    return () => { cancelled = true }
  }, [db, selectedIds, toast, user])

  const photoForMember = useCallback((member: Member) => {
    const source = photoSourceByMember[member.id] || (cardPhotos[member.id] ? 'card' : 'registry')
    return source === 'card' && cardPhotos[member.id] ? cardPhotos[member.id] : memberImage(member)
  }, [cardPhotos, photoSourceByMember])

  const ensureMemberToken = useCallback((member: Member, regenerate = false): Promise<string> => {
    if (!db) return Promise.reject(new Error('Member verification is unavailable without Firestore.'))
    if (!textValue(member.memberId)) return Promise.reject(new Error('A Member ID is required for verification QR generation.'))
    const existingRequest = tokenPromisesRef.current.get(member.id)
    if (existingRequest) return existingRequest

    const request = (async () => {
      const mappingRef = doc(db, 'memberCardVerificationTokens', member.id)
      const mapping = await getDoc(mappingRef)
      const previousToken = textValue(mapping.data()?.token)
      const publicFields = {
        memberId: textValue(member.memberId),
        name: textValue(member.name),
        designation: textValue(member.designation),
        status: verificationStatus(member),
        expiryDate: expiryDateForVerification(member.expiryDate),
        updatedAt: serverTimestamp(),
      }

      if (!regenerate && /^[a-f0-9]{64}$/.test(previousToken)) {
        const verificationRef = doc(db, 'membershipCardVerifications', previousToken)
        const verification = await getDoc(verificationRef)
        if (verification.exists()) {
          await setDoc(verificationRef, publicFields)
          setQrTokens(current => ({ ...current, [member.id]: previousToken }))
          return previousToken
        }
      }

      const token = createVerificationToken()
      const batch = writeBatch(db)
      batch.set(mappingRef, { token, memberId: textValue(member.memberId), updatedAt: serverTimestamp() })
      batch.set(doc(db, 'membershipCardVerifications', token), publicFields)
      if (/^[a-f0-9]{64}$/.test(previousToken)) {
        batch.delete(doc(db, 'membershipCardVerifications', previousToken))
      }
      await batch.commit()
      setQrTokens(current => ({ ...current, [member.id]: token }))
      return token
    })()

    tokenPromisesRef.current.set(member.id, request)
    const clearRequest = () => {
      if (tokenPromisesRef.current.get(member.id) === request) tokenPromisesRef.current.delete(member.id)
    }
    void request.then(clearRequest, clearRequest)
    return request
  }, [db])

  useEffect(() => {
    let cancelled = false
    if (!design.qrEnabled || design.qrMode !== 'automatic' || selectedMembers.length === 0) return
    const createCodes = async () => {
      for (const member of selectedMembers) {
        try {
          const token = await ensureMemberToken(member)
          const url = `https://www.humanrightsaffairs.org/verify-membership/${token}`
          const image = await QRCode.toDataURL(url, { errorCorrectionLevel: 'Q', margin: 2, width: 512 })
          if (!cancelled) {
            setQrTokens(current => ({ ...current, [member.id]: token }))
            setQrImages(current => ({ ...current, [member.id]: image }))
          }
        } catch (error) {
          console.error('Unable to create a membership verification QR code.', error)
          if (!cancelled) toast({ variant: 'destructive', title: 'QR code could not be generated', description: `Verification setup failed for ${member.memberId || member.name || 'a selected member'}.` })
        }
      }
    }
    void createCodes()
    return () => { cancelled = true }
  }, [design.qrEnabled, design.qrMode, ensureMemberToken, selectedMembers, toast])

  const updateDesign = useCallback((updater: (current: Design) => Design) => {
    const current = designRef.current
    const next = updater(current)
    if (next === current) return
    if (!historyGroupRef.current) {
      undoStackRef.current = [...undoStackRef.current.slice(-49), current]
      redoStackRef.current = []
      setHistoryVersion(version => version + 1)
    }
    designRef.current = next
    setDesign(next)
  }, [])

  const beginHistoryGroup = () => {
    if (historyGroupRef.current) return
    undoStackRef.current = [...undoStackRef.current.slice(-49), designRef.current]
    redoStackRef.current = []
    historyGroupRef.current = true
    setHistoryVersion(version => version + 1)
  }

  const finishHistoryGroup = () => {
    if (!historyGroupRef.current) return
    historyGroupRef.current = false
    setHistoryVersion(version => version + 1)
  }

  const undoDesign = () => {
    const previous = undoStackRef.current.pop()
    if (!previous) return
    redoStackRef.current.push(designRef.current)
    designRef.current = previous
    setDesign(previous)
    setHistoryVersion(version => version + 1)
  }

  const redoDesign = () => {
    const next = redoStackRef.current.pop()
    if (!next) return
    undoStackRef.current.push(designRef.current)
    designRef.current = next
    setDesign(next)
    setHistoryVersion(version => version + 1)
  }

  const toggleField = (field: FieldId, checked: boolean) => {
    updateDesign(current => ({
      ...current,
      fields: { ...current.fields, [side]: checked
        ? [...current.fields[side], field]
        : current.fields[side].filter(item => item !== field) },
    }))
  }

  const moveFieldToSide = (field: FieldId, destination: Side) => {
    updateDesign(current => ({
      ...current,
      fields: {
        ...current.fields,
        [side]: current.fields[side].filter(item => item !== field),
        [destination]: current.fields[destination].includes(field) ? current.fields[destination] : [...current.fields[destination], field],
      },
    }))
  }

  const reorderField = (target: FieldId) => {
    if (!draggedField || draggedField === target) return
    updateDesign(current => {
      const order = [...current.fields[side]]
      const from = order.indexOf(draggedField)
      const to = order.indexOf(target)
      if (from < 0 || to < 0) return current
      const slots = order.map((field, index) => {
        const position = current.positions[side][field]
        return isPosition(position) ? position : defaultPosition(side, field, index)
      })
      order.splice(from, 1)
      order.splice(to, 0, draggedField)
      const positions = { ...current.positions[side] }
      order.forEach((field, index) => { positions[field] = slots[index] })
      return {
        ...current,
        fields: { ...current.fields, [side]: order },
        positions: { ...current.positions, [side]: positions },
      }
    })
    setDraggedField(null)
  }

  const updateMemberNameStyle = (patch: Partial<MemberNameStyle>) => {
    if (hasMemberNameOverride && activeMember) {
      setMemberNameOverrides(current => {
        const override = current[activeMember.id]?.[side]
        if (!override) return current
        const style = normalizeMemberNameStyle({ ...override.style, ...patch }, DEFAULT_MEMBER_NAME_STYLES[side])
        const position = clampNamePosition(override.position, style, activeMember.name || '', currentStyle.fontSize)
        return {
          ...current,
          [activeMember.id]: {
            ...current[activeMember.id],
            [side]: { style, position },
          },
        }
      })
      return
    }

    updateDesign(current => {
      const style = normalizeMemberNameStyle({ ...current.memberNameStyles[side], ...patch }, DEFAULT_MEMBER_NAME_STYLES[side])
      const oldPosition = current.positions[side].name || defaultPosition(side, 'name', 0)
      const position = clampNamePosition(oldPosition, style, activeMember?.name || '', current.styles[side].fontSize)
      return {
        ...current,
        memberNameStyles: { ...current.memberNameStyles, [side]: style },
        positions: { ...current.positions, [side]: { ...current.positions[side], name: position } },
      }
    })
  }

  const updateMemberNamePosition = (patch: Partial<Position>) => {
    const position = clampNamePosition(
      { ...currentNamePosition, ...patch },
      currentNameStyle,
      activeMember?.name || '',
      currentStyle.fontSize,
    )
    if (hasMemberNameOverride && activeMember) {
      setMemberNameOverrides(current => {
        const override = current[activeMember.id]?.[side]
        if (!override) return current
        return {
          ...current,
          [activeMember.id]: {
            ...current[activeMember.id],
            [side]: { ...override, position },
          },
        }
      })
      return
    }
    updateDesign(current => ({
      ...current,
      positions: { ...current.positions, [side]: { ...current.positions[side], name: position } },
    }))
  }

  const setMemberNameOverride = (enabled: boolean) => {
    if (!activeMember) return
    setMemberNameOverrides(current => {
      const existing = current[activeMember.id] || {}
      if (enabled) {
        return {
          ...current,
          [activeMember.id]: {
            ...existing,
            [side]: { style: currentNameStyle, position: currentNamePosition },
          },
        }
      }
      const next = { ...existing }
      delete next[side]
      const overrides = { ...current }
      if (next.front || next.back) overrides[activeMember.id] = next
      else delete overrides[activeMember.id]
      return overrides
    })
  }

  const resetMemberNameCustomization = () => {
    if (hasMemberNameOverride && activeMember) {
      setMemberNameOverride(false)
      return
    }
    updateDesign(current => ({
      ...current,
      memberNameStyles: { ...current.memberNameStyles, [side]: DEFAULT_MEMBER_NAME_STYLES[side] },
      positions: { ...current.positions, [side]: { ...current.positions[side], name: DEFAULT_DESIGN.positions[side].name } },
    }))
  }

  const positionForSide = (targetSide: Side, field: ElementId, index: number, memberId?: string): Position => {
    if (field === 'name' && memberId) return namePositionFor(targetSide, memberId)
    const position = design.positions[targetSide][field]
    if (isPosition(position)) return position
    if (field === 'logo') return { x: 2, y: 3 }
    if (field === 'brandName') return { x: 19, y: 4 }
    if (field === 'registration') return { x: 19, y: 12 }
    if (field === 'website') return { x: 67, y: 96 }
    if (field === 'brandStripe') return { x: 0, y: 0 }
    if (field === 'qr') return { x: 100 - design.qrSize - 3, y: 59 }
    if (field === 'declaration') return { x: 4, y: 23 }
    if (field === 'chairmanSignature') return { x: 4, y: 76 }
    if (field === 'seal') return { x: 39, y: 74 }
    if (field === 'authorization') return { x: 57, y: 82 }
    return defaultPosition(targetSide, field, index)
  }

  const positionFor = (field: ElementId, index: number) => positionForSide(side, field, index, activeMember?.id)

  const elementGeometry = (targetSide: Side, element: ElementId, index = 0, member?: Member) => {
    const settings = design.elementSettings[targetSide][element] || {}
    const nameStyle = nameStyleFor(targetSide, member?.id)
    const position = positionForSide(targetSide, element, index, member?.id)
    const fieldWidth = targetSide === 'back' && element === 'address' ? 60
      : targetSide === 'back' && element === 'phone' ? 30
        : targetSide === 'back' && element === 'joiningDate' ? 28
          : targetSide === 'back' && element === 'validity' ? 30 : 60
    const defaultWidth = element === 'logo' ? design.logoSize
      : element === 'photo' ? design.photoSize
        : element === 'qr' ? design.qrSize
          : element === 'brandName' ? 77
            : element === 'registration' ? 78
              : element === 'website' ? 30
                : element === 'brandStripe' ? 100
                  : element === 'declaration' ? 92
                    : element === 'chairmanSignature' ? design.chairmanSignatureSize
                      : element === 'seal' ? design.sealSize
                        : element === 'authorization' ? 40
                          : element === 'name' ? nameStyle.width : fieldWidth
    const defaultHeight = element === 'logo' || element === 'qr' ? defaultWidth * 85.6 / 54
      : element === 'photo' ? defaultWidth * 85.6 / 54 * 3.8 / 3
        : element === 'brandName' ? 8
          : element === 'registration' ? 5
            : element === 'website' ? 5
              : element === 'brandStripe' ? 7
                : element === 'declaration' ? 38
                  : element === 'chairmanSignature' ? 17
                    : element === 'seal' ? defaultWidth * 85.6 / 54
                      : element === 'authorization' ? 12
                                        : element === 'name' ? estimatedNameHeightPercent(nameStyle, member?.name || '', design.styles[targetSide].fontSize)
                                          : element === 'signature' ? 12 : 10
    const defaultLayers: Record<ElementId, number> = {
      brandStripe: 0, brandName: 1, registration: 1, website: 1, logo: 2,
      photo: 2, memberId: 2, name: 2, parentName: 2, designation: 2, department: 2,
      dateOfBirth: 2, bloodGroup: 2, phone: 2, email: 2, address: 2, joiningDate: 2,
      category: 2, validity: 2, branch: 2, signature: 2, declaration: 2,
      chairmanSignature: 3, seal: 3, authorization: 3, qr: 4,
    }
    return {
      x: position.x,
      y: position.y,
      width: element === 'name' ? nameStyle.width : typeof settings.width === 'number' && settings.width > 0 ? settings.width : defaultWidth,
      height: typeof settings.height === 'number' && settings.height > 0 ? settings.height : defaultHeight,
      rotation: settings.rotation || 0,
      layer: settings.layer ?? defaultLayers[element],
      visible: settings.visible !== false &&
        (!FIELD_OPTIONS.some(field => field.id === element) || design.fields[targetSide].includes(element as FieldId)) &&
        (element !== 'qr' || design.qrEnabled && design.qrSide === targetSide && (design.qrMode === 'uploaded' ? Boolean(design.uploadedQrData) : Boolean(member && qrImages[member.id]))) &&
        (element !== 'declaration' || targetSide === 'back' && design.declarationEnabled && Boolean(design.declarationText.trim())) &&
        (element !== 'chairmanSignature' && element !== 'seal' && element !== 'authorization' || targetSide === 'back'),
      locked: settings.locked === true,
    }
  }

  const updateElementSettings = (element: ElementId, patch: Partial<ElementSettings>) => {
    updateDesign(current => ({
      ...current,
      elementSettings: {
        ...current.elementSettings,
        [side]: {
          ...current.elementSettings[side],
          [element]: { ...current.elementSettings[side][element], ...patch },
        },
      },
    }))
  }

  const updateDuplicate = (id: string, patch: Partial<DuplicateElement>) => {
    updateDesign(current => ({
      ...current,
      duplicates: {
        ...current.duplicates,
        [side]: current.duplicates[side].map(item => item.id === id ? { ...item, ...patch } : item),
      },
    }))
  }

  const duplicateGeometry = (item: DuplicateElement) => ({
    x: item.position.x,
    y: item.position.y,
    width: item.width,
    height: item.height,
    rotation: item.rotation,
    layer: item.layer,
    visible: item.visible,
    locked: item.locked,
  })

  const selectedGeometry = () => {
    const duplicate = selectedDuplicateId
      ? design.duplicates[side].find(item => item.id === selectedDuplicateId)
      : undefined
    return duplicate ? duplicateGeometry(duplicate) : selectedElement ? elementGeometry(side, selectedElement, 0, activeMember) : null
  }

  const updateSelectedSettings = (patch: Partial<ElementSettings>) => {
    if (!selectedElement) return
    if (selectedDuplicateId) {
      updateDuplicate(selectedDuplicateId, patch)
    } else {
      updateElementSettings(selectedElement, patch)
    }
  }

  const setElementPosition = (element: ElementId, position: Position) => {
    if (element === 'name') {
      updateMemberNamePosition(position)
      return
    }
    updateDesign(current => ({
      ...current,
      positions: { ...current.positions, [side]: { ...current.positions[side], [element]: position } },
    }))
  }

  const setSelectedPosition = (position: Position) => {
    if (!selectedElement) return
    if (selectedDuplicateId) updateDuplicate(selectedDuplicateId, { position })
    else setElementPosition(selectedElement, position)
  }

  const beginElementMove = (event: React.PointerEvent<HTMLElement>, element: ElementId) => {
    event.stopPropagation()
    setSelectedElement(element)
    setSelectedDuplicateId(null)
    setMovingDuplicateId(null)
    if (elementGeometry(side, element, 0, activeMember).locked) return
    const rect = cardRef.current?.getBoundingClientRect()
    if (rect) {
      const geometry = elementGeometry(side, element, 0, activeMember)
      pointerOffsetRef.current = {
        x: ((event.clientX - rect.left) / rect.width) * 100 - geometry.x,
        y: ((event.clientY - rect.top) / rect.height) * 100 - geometry.y,
      }
    }
    beginHistoryGroup()
    cardRef.current?.focus({ preventScroll: true })
    cardRef.current?.setPointerCapture(event.pointerId)
    setMovingElement(element)
  }

  const beginDuplicateMove = (event: React.PointerEvent<HTMLElement>, duplicate: DuplicateElement) => {
    event.stopPropagation()
    setSelectedElement(duplicate.source)
    setSelectedDuplicateId(duplicate.id)
    if (duplicate.locked) return
    const rect = cardRef.current?.getBoundingClientRect()
    if (rect) {
      pointerOffsetRef.current = {
        x: ((event.clientX - rect.left) / rect.width) * 100 - duplicate.position.x,
        y: ((event.clientY - rect.top) / rect.height) * 100 - duplicate.position.y,
      }
    }
    beginHistoryGroup()
    cardRef.current?.focus({ preventScroll: true })
    cardRef.current?.setPointerCapture(event.pointerId)
    setMovingElement(duplicate.source)
    setMovingDuplicateId(duplicate.id)
  }

  const beginElementResize = (event: React.PointerEvent<HTMLButtonElement>, element: ElementId, corner: ResizeState['corner'], duplicateId?: string) => {
    event.preventDefault()
    event.stopPropagation()
    const duplicate = duplicateId ? design.duplicates[side].find(item => item.id === duplicateId) : undefined
    const geometry = duplicate ? duplicateGeometry(duplicate) : elementGeometry(side, element, 0, activeMember)
    if (geometry.locked || !cardRef.current) return
    beginHistoryGroup()
    cardRef.current.setPointerCapture(event.pointerId)
    setSelectedElement(element)
    setResizeState({
      element,
      duplicateId,
      corner,
      pointerX: event.clientX,
      pointerY: event.clientY,
      x: geometry.x,
      y: geometry.y,
      width: geometry.width,
      height: geometry.height,
    })
  }

  const updatePosition = (event: React.PointerEvent<HTMLDivElement>) => {
    if (!cardRef.current || (!movingElement && !resizeState)) return
    const rect = cardRef.current.getBoundingClientRect()
    if (resizeState) {
      const duplicate = resizeState.duplicateId
        ? design.duplicates[side].find(item => item.id === resizeState.duplicateId)
        : undefined
      const dx = (event.clientX - resizeState.pointerX) / rect.width * 100
      const dy = (event.clientY - resizeState.pointerY) / rect.height * 100
      const growsRight = resizeState.corner.endsWith('e')
      const growsDown = resizeState.corner.startsWith('s')
      let width = Math.max(resizeState.element === 'name' ? 20 : 5, resizeState.width + (growsRight ? dx : -dx))
      let height = Math.max(3, resizeState.height + (growsDown ? dy : -dy))
      if (['logo', 'photo', 'qr'].includes(resizeState.element)) {
        const ratio = resizeState.height / Math.max(1, resizeState.width)
        const scaleX = width / resizeState.width
        const scaleY = height / resizeState.height
        const scale = Math.max(0.1, (scaleX + scaleY) / 2)
        width = resizeState.width * scale
        height = width * ratio
      }
      width = Math.min(width, 100)
      height = Math.min(height, 100)
      const x = Math.min(100 - width, Math.max(0, resizeState.x + (growsRight ? 0 : resizeState.width - width)))
      const y = Math.min(100 - height, Math.max(0, resizeState.y + (growsDown ? 0 : resizeState.height - height)))
      if (duplicate) {
        updateDuplicate(duplicate.id, { width, height, position: { x, y } })
      } else {
        if (resizeState.element === 'name') updateMemberNameStyle({ width })
        updateElementSettings(resizeState.element, { width, height })
        if (resizeState.element !== 'name') setElementPosition(resizeState.element, { x, y })
        else updateMemberNamePosition({ x, y })
      }
      return
    }
    if (!movingElement) return

    const movingDuplicate = movingDuplicateId
      ? design.duplicates[side].find(item => item.id === movingDuplicateId)
      : undefined
    const geometry = movingDuplicate
      ? duplicateGeometry(movingDuplicate)
      : elementGeometry(side, movingElement, 0, activeMember)
    let x = Math.min(100 - geometry.width, Math.max(0, ((event.clientX - rect.left) / rect.width) * 100 - pointerOffsetRef.current.x))
    let y = Math.min(100 - geometry.height, Math.max(0, ((event.clientY - rect.top) / rect.height) * 100 - pointerOffsetRef.current.y))
    const grid = design.grid[side]
    if (grid.snap) {
      const xStep = grid.spacingCm / 8.56 * 100
      const yStep = grid.spacingCm / 5.4 * 100
      x = Math.round(x / xStep) * xStep
      y = Math.round(y / yStep) * yStep
    }

    let guideX: number | null = null
    let guideY: number | null = null
    const nearestGuide = (center: number, values: number[]) =>
      values.reduce((nearest, value) => Math.abs(center - value) < Math.abs(center - nearest) ? value : nearest, values[0])
    const otherGeometries = ELEMENT_IDS
      .filter(element => element !== movingElement && (!FIELD_OPTIONS.some(field => field.id === element) || design.fields[side].includes(element as FieldId)))
      .map(element => elementGeometry(side, element, 0, activeMember))
      .filter(item => item.visible)
    const duplicateGeometries = design.duplicates[side]
      .filter(item => item.id !== movingDuplicateId && item.visible)
      .map(duplicateGeometry)
    const centerX = x + geometry.width / 2
    const centerY = y + geometry.height / 2
    const xTarget = nearestGuide(centerX, [50, ...otherGeometries.map(item => item.x + item.width / 2), ...duplicateGeometries.map(item => item.x + item.width / 2)])
    const yTarget = nearestGuide(centerY, [50, ...otherGeometries.map(item => item.y + item.height / 2), ...duplicateGeometries.map(item => item.y + item.height / 2)])
    if (Math.abs(centerX - xTarget) <= 1.5) {
      x = xTarget - geometry.width / 2
      guideX = xTarget
    }
    if (Math.abs(centerY - yTarget) <= 1.5) {
      y = yTarget - geometry.height / 2
      guideY = yTarget
    }
    x = Math.min(100 - geometry.width, Math.max(0, x))
    y = Math.min(100 - geometry.height, Math.max(0, y))
    setAlignmentGuides({ x: guideX, y: guideY })
    if (movingDuplicate) updateDuplicate(movingDuplicate.id, { position: { x, y } })
    else setElementPosition(movingElement, { x, y })
  }

  const handleCardKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (!selectedElement || !['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(event.key)) return
    const geometry = selectedGeometry()
    if (!geometry) return
    if (geometry.locked) return
    event.preventDefault()
    const distance = event.shiftKey ? 1 : 0.1
    const dx = event.key === 'ArrowLeft' ? -distance / 8.56 * 100 : event.key === 'ArrowRight' ? distance / 8.56 * 100 : 0
    const dy = event.key === 'ArrowUp' ? -distance / 5.4 * 100 : event.key === 'ArrowDown' ? distance / 5.4 * 100 : 0
    setSelectedPosition({
      x: Math.min(100 - geometry.width, Math.max(0, geometry.x + dx)),
      y: Math.min(100 - geometry.height, Math.max(0, geometry.y + dy)),
    })
  }

  const backPositionFor = (element: 'declaration' | 'chairmanSignature' | 'seal'): Position => {
    const position = design.positions.back[element]
    if (isPosition(position)) return position
    if (element === 'declaration') return { x: 4, y: 23 }
    if (element === 'chairmanSignature') return { x: 4, y: 79 }
    return { x: 40, y: 75 }
  }

  const updateBackPosition = (element: 'declaration' | 'chairmanSignature' | 'seal', patch: Partial<Position>) => {
    updateDesign(current => ({
      ...current,
      positions: {
        ...current.positions,
        back: {
          ...current.positions.back,
          [element]: { ...backPositionFor(element), ...patch },
        },
      },
    }))
  }

  const updateStyle = (patch: Partial<SideStyle>) => updateDesign(current => ({
    ...current,
    styles: { ...current.styles, [side]: { ...current.styles[side], ...patch } },
  }))

  const saveDesign = () => {
    try {
      localStorage.setItem(DESIGN_STORAGE_KEY, JSON.stringify(design))
      toast({ title: 'Design saved on this device' })
    } catch (error) {
      console.error('Unable to save identity card design.', error)
      toast({ variant: 'destructive', title: 'Could not save design' })
    }
  }

  const saveTemplate = () => {
    const name = templateName.trim()
    if (!name) {
      toast({ variant: 'destructive', title: 'Enter a template name' })
      return
    }
    const updated = [...templates.filter(template => template.name !== name), { name, design }]
    try {
      localStorage.setItem(TEMPLATE_STORAGE_KEY, JSON.stringify(updated))
      setTemplates(updated)
      setActiveTemplate(name)
      setTemplateName('')
      toast({ title: 'Template saved on this device', description: 'Templates contain design settings only.' })
    } catch (error) {
      console.error('Unable to save identity card template.', error)
      toast({ variant: 'destructive', title: 'Could not save template' })
    }
  }

  const loadTemplate = (name: string) => {
    setActiveTemplate(name)
    setTemplateName(name)
    if (!name) return
    const template = templates.find(item => item.name === name)
    if (template) setDesign(normalizedDesign(template.design))
  }

  const deleteTemplate = (name: string) => {
    const updated = templates.filter(template => template.name !== name)
    try {
      localStorage.setItem(TEMPLATE_STORAGE_KEY, JSON.stringify(updated))
      setTemplates(updated)
      if (activeTemplate === name) setActiveTemplate('')
    } catch (error) {
      console.error('Unable to remove identity card template.', error)
      toast({ variant: 'destructive', title: 'Could not remove template' })
    }
  }

  const resetDesign = () => {
    setDesign(DEFAULT_DESIGN)
    setMemberNameOverrides({})
    setActiveTemplate('')
    undoStackRef.current = []
    redoStackRef.current = []
    historyGroupRef.current = false
    setHistoryVersion(version => version + 1)
    try {
      localStorage.removeItem(DESIGN_STORAGE_KEY)
    } catch (error) {
      console.error('Unable to clear saved identity card design.', error)
      toast({ variant: 'destructive', title: 'Could not reset saved design' })
    }
  }

  const handlePhotoSelection = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return
    const allowedTypes = ['image/jpeg', 'image/png', 'image/webp']
    const allowedExtensions = /\.(jpe?g|png|webp)$/i
    if (!allowedTypes.includes(file.type) && !allowedExtensions.test(file.name)) {
      toast({ variant: 'destructive', title: 'Unsupported photograph format', description: 'Choose a JPG, JPEG, PNG, or WEBP image.' })
      return
    }
    if (file.size > 12 * 1024 * 1024) {
      toast({ variant: 'destructive', title: 'Photograph is too large', description: 'Choose an image smaller than 12 MB.' })
      return
    }
    if (!activeMember) {
      toast({ variant: 'destructive', title: 'Select a member first' })
      return
    }
    setCropFile(file)
    setCropImageReady(false)
    setCropSource(URL.createObjectURL(file))
    setCropX(50)
    setCropY(50)
    setCropZoom(1)
  }

  useEffect(() => {
    if (!cropSource) return
    return () => URL.revokeObjectURL(cropSource)
  }, [cropSource])

  const closeCropEditor = () => {
    setCropSource('')
    setCropFile(null)
    setCropImageReady(false)
  }

  const saveCroppedPhoto = async () => {
    if (!activeMember || !cropSource || !user?.email || !db || photoUploading) return
    if (!textValue(activeMember.memberId)) {
      toast({ variant: 'destructive', title: 'A Member ID is required to save this photograph.' })
      return
    }
    setPhotoUploading(true)
    try {
      const sourceImage = new Image()
      await new Promise<void>((resolve, reject) => {
        sourceImage.onload = () => resolve()
        sourceImage.onerror = () => reject(new Error('The selected photograph could not be decoded.'))
        sourceImage.src = cropSource
      })
      const canvas = document.createElement('canvas')
      canvas.width = 600
      canvas.height = 760
      const context = canvas.getContext('2d')
      if (!context) throw new Error('Photo cropping is unavailable in this browser.')
      const coverScale = Math.max(canvas.width / sourceImage.naturalWidth, canvas.height / sourceImage.naturalHeight) * cropZoom
      const drawnWidth = sourceImage.naturalWidth * coverScale
      const drawnHeight = sourceImage.naturalHeight * coverScale
      const offsetX = (drawnWidth - canvas.width) * (cropX / 100)
      const offsetY = (drawnHeight - canvas.height) * (cropY / 100)
      context.drawImage(sourceImage, -offsetX, -offsetY, drawnWidth, drawnHeight)
      let photoData = canvas.toDataURL('image/webp', 0.84)
      if (!photoData.startsWith('data:image/webp,')) photoData = canvas.toDataURL('image/png')
      if (photoData.length > 800000) {
        for (const quality of [0.72, 0.6, 0.48]) {
          photoData = canvas.toDataURL('image/webp', quality)
          if (photoData.length <= 800000) break
        }
      }
      if (photoData.length > 800000) {
        throw new Error('This photograph is still too large after cropping. Choose a smaller source image.')
      }
      const contentType = photoData.startsWith('data:image/webp,') ? 'image/webp' : 'image/png'
      await setDoc(doc(db, 'memberCardPhotos', activeMember.id), {
        memberId: textValue(activeMember.memberId),
        photoData,
        contentType,
        updatedAt: serverTimestamp(),
        updatedBy: user.email.trim().toLowerCase(),
      })
      setCardPhotos(current => ({ ...current, [activeMember.id]: photoData }))
      setPhotoSourceByMember(current => ({ ...current, [activeMember.id]: 'card' }))
      closeCropEditor()
      toast({ title: 'Identity-card photograph saved', description: 'The Members Registry photograph was not changed.' })
    } catch (error) {
      console.error('Unable to save the identity-card photograph.', error)
      toast({ variant: 'destructive', title: 'Photograph upload failed', description: error instanceof Error ? error.message : 'Check member permissions and try again.' })
    } finally {
      setPhotoUploading(false)
    }
  }

  const removeCardPhoto = async () => {
    if (!activeMember || !db) return
    try {
      await deleteDoc(doc(db, 'memberCardPhotos', activeMember.id))
      setCardPhotos(current => {
        const next = { ...current }
        delete next[activeMember.id]
        return next
      })
      setPhotoSourceByMember(current => ({ ...current, [activeMember.id]: 'registry' }))
      toast({ title: 'Card-specific photograph removed' })
    } catch (error) {
      console.error('Unable to remove the identity-card photograph.', error)
      toast({ variant: 'destructive', title: 'Could not remove photograph', description: 'Check member permissions and try again.' })
    }
  }

  const uploadQrImage = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type) && !/\.(png|jpe?g|webp)$/i.test(file.name)) {
      toast({ variant: 'destructive', title: 'Unsupported QR image format', description: 'Choose a PNG, JPG, JPEG, or WEBP image.' })
      return
    }
    if (file.size > 12 * 1024 * 1024) {
      toast({ variant: 'destructive', title: 'QR image is too large', description: 'Choose an image smaller than 12 MB.' })
      return
    }

    setQrUploading(true)
    const source = URL.createObjectURL(file)
    try {
      const image = new Image()
      await new Promise<void>((resolve, reject) => {
        image.onload = () => resolve()
        image.onerror = () => reject(new Error('The selected QR image could not be decoded.'))
        image.src = source
      })
      for (const maximumDimension of [768, 512, 384]) {
        const scale = Math.min(1, maximumDimension / Math.max(image.naturalWidth, image.naturalHeight))
        const canvas = document.createElement('canvas')
        canvas.width = Math.max(1, Math.round(image.naturalWidth * scale))
        canvas.height = Math.max(1, Math.round(image.naturalHeight * scale))
        const context = canvas.getContext('2d')
        if (!context) throw new Error('QR image processing is unavailable in this browser.')
        context.drawImage(image, 0, 0, canvas.width, canvas.height)
        const imageData = canvas.toDataURL('image/png')
        if (imageData.length > 800000) continue
        const preview = new Image()
        await new Promise<void>((resolve, reject) => {
          preview.onload = () => resolve()
          preview.onerror = () => reject(new Error('The processed QR image could not be previewed.'))
          preview.src = imageData
        })
        const verified = await validateMembershipQrImage(preview)
        updateDesign(current => ({
          ...current,
          qrEnabled: true,
          qrMode: 'uploaded',
          uploadedQrData: imageData,
          uploadedQrVerified: verified,
        }))
        toast({
          title: 'QR image uploaded',
          description: verified
            ? 'The image contains an official membership verification URL.'
            : 'The image is available for printing, but its verification URL could not be confirmed.',
        })
        return
      }
      throw new Error('This QR image is too large to save. Choose a simpler or smaller image.')
    } catch (error) {
      console.error('Unable to process the uploaded identity-card QR image.', error)
      toast({ variant: 'destructive', title: 'QR image upload failed', description: error instanceof Error ? error.message : 'Choose another QR image and try again.' })
    } finally {
      URL.revokeObjectURL(source)
      setQrUploading(false)
    }
  }

  const removeQrImage = () => {
    updateDesign(current => ({
      ...current,
      uploadedQrData: '',
      uploadedQrVerified: false,
      qrMode: 'automatic',
    }))
    toast({ title: 'Uploaded QR image removed', description: 'Automatic membership verification QR generation is selected.' })
  }

  const uploadBrandAsset = async (event: React.ChangeEvent<HTMLInputElement>, asset: BrandAssetKey) => {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file || !db || !user?.email || brandAssetUploading) return
    setBrandAssetUploading(asset)
    try {
      const { imageData, contentType } = await encodeBrandAsset(file)
      await setDoc(doc(db, 'identityCardBrandAssets', asset), {
        imageData,
        contentType,
        updatedAt: serverTimestamp(),
        updatedBy: user.email.trim().toLowerCase(),
      })
      toast({
        title: asset === 'chairman-signature' ? 'Chairman signature saved' : 'Official Trust seal saved',
        description: 'This image is reusable on authorized identity cards and does not contain member data.',
      })
    } catch (error) {
      console.error(`Unable to save the identity-card ${asset} image.`, error)
      toast({ variant: 'destructive', title: 'Brand image upload failed', description: error instanceof Error ? error.message : 'Check member permissions and try again.' })
    } finally {
      setBrandAssetUploading(null)
    }
  }

  const removeBrandAsset = async (asset: BrandAssetKey) => {
    if (!db || brandAssetUploading) return
    setBrandAssetUploading(asset)
    try {
      await deleteDoc(doc(db, 'identityCardBrandAssets', asset))
      toast({ title: asset === 'chairman-signature' ? 'Chairman signature removed' : 'Official Trust seal removed' })
    } catch (error) {
      console.error(`Unable to remove the identity-card ${asset} image.`, error)
      toast({ variant: 'destructive', title: 'Brand image could not be removed', description: 'Check member permissions and try again.' })
    } finally {
      setBrandAssetUploading(null)
    }
  }

  const regenerateQrCode = async () => {
    if (!activeMember) return
    try {
      const token = await ensureMemberToken(activeMember, true)
      const image = await QRCode.toDataURL(`https://www.humanrightsaffairs.org/verify-membership/${token}`, {
        errorCorrectionLevel: 'Q',
        margin: 2,
        width: 512,
      })
      setQrTokens(current => ({ ...current, [activeMember.id]: token }))
      setQrImages(current => ({ ...current, [activeMember.id]: image }))
      updateDesign(current => ({ ...current, qrMode: 'automatic' }))
      toast({ title: 'Verification QR regenerated', description: 'The previous verification link has been revoked.' })
    } catch (error) {
      console.error('Unable to regenerate a membership verification QR code.', error)
      toast({ variant: 'destructive', title: 'QR code could not be regenerated' })
    }
  }

  const printCards = async () => {
    if (!selectedMembers.length) {
      toast({ variant: 'destructive', title: 'Select at least one member' })
      return
    }
    if (photosLoading) {
      toast({ title: 'Photographs are still loading', description: 'Wait for selected member photos to finish loading before printing.' })
      return
    }
    setQrPreparing(true)
    try {
      if (design.qrEnabled && design.qrMode === 'automatic') {
        const results = await Promise.all(selectedMembers.map(async member => {
          const token = await ensureMemberToken(member)
          const image = await QRCode.toDataURL(`https://www.humanrightsaffairs.org/verify-membership/${token}`, {
            errorCorrectionLevel: 'Q',
            margin: 2,
            width: 512,
          })
          return [member.id, image] as const
        }))
        setQrImages(current => ({ ...current, ...Object.fromEntries(results) }))
      }
      await new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())))
      window.print()
    } catch (error) {
      console.error('Unable to prepare identity-card output.', error)
      toast({ variant: 'destructive', title: 'Identity cards could not be prepared', description: 'Check permissions and try again.' })
    } finally {
      setQrPreparing(false)
    }
  }

  const printMembers = selectedMembers.length > 1 ? selectedMembers : activeMember ? [activeMember] : []

  const elementStyleFor = (targetSide: Side, element: ElementId, member?: Member): React.CSSProperties => {
    const geometry = elementGeometry(targetSide, element, 0, member)
    return {
      left: `${geometry.x}%`,
      top: `${geometry.y}%`,
      width: `${geometry.width}%`,
      height: `${geometry.height}%`,
      zIndex: geometry.layer,
      transform: geometry.rotation ? `rotate(${geometry.rotation}deg)` : undefined,
      display: geometry.visible ? undefined : 'none',
      boxSizing: 'border-box',
    }
  }

  const renderDuplicate = (member: Member, targetSide: Side, duplicate: DuplicateElement, editor: boolean): React.ReactNode => {
    const source = duplicate.source
    const qrImage = design.qrMode === 'uploaded' ? design.uploadedQrData : qrImages[member.id]
    if (!duplicate.visible) return null
    if (source === 'qr' && (!design.qrEnabled || design.qrSide !== targetSide || !qrImage)) return null
    if (source === 'declaration' && (targetSide !== 'back' || !design.declarationEnabled || !design.declarationText.trim())) return null
    if (['chairmanSignature', 'seal', 'authorization'].includes(source) && targetSide !== 'back') return null
    const position = duplicate.position
    const style: React.CSSProperties = {
      left: `${position.x}%`,
      top: `${position.y}%`,
      width: `${duplicate.width}%`,
      height: `${duplicate.height}%`,
      zIndex: duplicate.layer,
      transform: duplicate.rotation ? `rotate(${duplicate.rotation}deg)` : undefined,
      boxSizing: 'border-box',
    }
    const className = editor ? `${styles.draggable}` : undefined
    const onPointerDown = editor ? (event: React.PointerEvent<HTMLElement>) => beginDuplicateMove(event, duplicate) : undefined
    const field = FIELD_OPTIONS.find(option => option.id === source)
    if (field) {
      const value = memberValue(member, field.id)
      const signature = textValue(member.signatureUrl) || textValue(member.signature)
      const image = source === 'photo' ? photoForMember(member) : source === 'signature' && /^(data:image\/|https?:\/\/)/i.test(signature) ? signature : ''
      if (source !== 'photo' && source !== 'signature' && !value) return null
      if ((source === 'photo' || source === 'signature') && !image && !value) return null
      const nameStyle = nameStyleFor(targetSide, member.id)
      const label = field.label
      return (
        <div key={duplicate.id} className={`${styles.cardField} ${className || ''} ${source === 'photo' ? styles.photoField : ''} ${source === 'signature' ? styles.signatureField : ''}`} onPointerDown={onPointerDown} style={{ ...style, color: design.styles[targetSide].text, fontSize: `${design.styles[targetSide].fontSize}px`, lineHeight: design.styles[targetSide].spacing, textAlign: source === 'name' ? nameStyle.alignment : design.styles[targetSide].alignment }}>
          {source === 'photo'
            ? <img src={image} alt="Member portrait duplicate" draggable={false} />
            : source === 'signature'
              ? image ? <img src={image} alt="Member signature duplicate" draggable={false} /> : signature
              : <><strong>{label}</strong><span style={source === 'name' ? memberNameTextStyle(nameStyle, value, position.y, design.styles[targetSide].fontSize) : undefined}>{source === 'name' ? formatMemberName(value, nameStyle.casing) : value}</span></>}
        </div>
      )
    }
    if (source === 'logo') return <img key={duplicate.id} className={`${styles.logo} ${className || ''}`} src="/HRAT%20Logo%20Transparent.png" alt="Human Rights Affairs Trust logo duplicate" draggable={false} onPointerDown={onPointerDown} style={{ ...style, objectFit: 'contain' }} />
    if (source === 'brandName') return <div key={duplicate.id} className={`${styles.orgName} ${className || ''}`} onPointerDown={onPointerDown} style={{ ...style, fontSize: `${design.brandFontSize}px` }}>HUMAN RIGHTS AFFAIRS TRUST</div>
    if (source === 'registration') return <div key={duplicate.id} className={`${styles.registration} ${className || ''}`} onPointerDown={onPointerDown} style={style}>Registered by (Govt. of India), NITI Aayog · Reg. No. WB/2025/0762605</div>
    if (source === 'website') return <div key={duplicate.id} className={`${styles.website} ${className || ''}`} onPointerDown={onPointerDown} style={style}>www.humanrightsaffairs.org</div>
    if (source === 'brandStripe') return <div key={duplicate.id} className={`${styles.brandStripe} ${className || ''}`} onPointerDown={onPointerDown} style={style} />
    if (source === 'qr') return <div key={duplicate.id} className={`${styles.qrCode} ${className || ''}`} onPointerDown={onPointerDown} style={style}><img src={qrImage} alt="Membership verification QR duplicate" draggable={false} /></div>
    if (source === 'declaration') return <div key={duplicate.id} className={`${styles.declaration} ${className || ''}`} onPointerDown={onPointerDown} style={{ ...style, fontSize: `${design.declarationFontSize}px`, lineHeight: design.declarationLineSpacing, textAlign: design.declarationAlignment }}>{design.declarationText}</div>
    if (source === 'chairmanSignature') return <div key={duplicate.id} className={`${styles.chairmanSignature} ${className || ''}`} onPointerDown={onPointerDown} style={{ ...style, textAlign: design.authorizationAlignment }}>{chairmanSignature ? <img src={chairmanSignature} alt="All India Chairman signature duplicate" /> : <div className={styles.signaturePlaceholder} />}<span>Signature of All India Chairman</span></div>
    if (source === 'seal') return officialSeal
      ? <img key={duplicate.id} className={`${styles.officialSeal} ${className || ''}`} src={officialSeal} alt="Official Trust seal duplicate" onPointerDown={onPointerDown} style={style} />
      : <div key={duplicate.id} className={`${styles.sealPlaceholder} ${className || ''}`} onPointerDown={onPointerDown} style={style}>Official Trust Seal</div>
    return <div key={duplicate.id} className={`${styles.authorizationArea} ${className || ''}`} onPointerDown={onPointerDown} style={{ ...style, textAlign: design.authorizationAlignment }}><strong>ALL INDIA CHAIRMAN</strong><span>HUMAN RIGHTS AFFAIRS TRUST<br />OFFICIAL AUTHORIZATION</span></div>
  }

  const renderCard = (member: Member, printSide: Side, printIndex: number) => {
    const printStyles = design.styles[printSide]
    const memberNameStyle = nameStyleFor(printSide, member.id)
    const memberNamePosition = namePositionFor(printSide, member.id)
    const printFields = design.fields[printSide]
    const sidePositions = design.positions[printSide]
    const qrImage = design.qrMode === 'uploaded' ? design.uploadedQrData : qrImages[member.id]
    return (
      <div
        className={styles.card}
        key={`${member.id}-${printSide}-${printIndex}`}
        style={{ backgroundColor: printStyles.background, borderColor: printStyles.border, borderWidth: `${printStyles.borderWidth}px`, fontFamily: printStyles.font }}
      >
        <div className={styles.brandStripe} style={elementStyleFor(printSide, 'brandStripe', member)} />
        <div className={styles.orgName} style={{ ...elementStyleFor(printSide, 'brandName', member), fontSize: `${design.brandFontSize}px` }}>HUMAN RIGHTS AFFAIRS TRUST</div>
        <div className={styles.registration} style={elementStyleFor(printSide, 'registration', member)}>Registered by (Govt. of India), NITI Aayog · Reg. No. WB/2025/0762605</div>
        <img
          className={styles.logo}
          src="/HRAT%20Logo%20Transparent.png"
          alt="Human Rights Affairs Trust logo"
          draggable={false}
          style={{ ...elementStyleFor(printSide, 'logo', member), objectFit: 'contain' }}
        />
        <div className={styles.website} style={elementStyleFor(printSide, 'website', member)}>www.humanrightsaffairs.org</div>
        {design.qrEnabled && design.qrSide === printSide && qrImage && (
          <div className={styles.qrCode} style={elementStyleFor(printSide, 'qr', member)}>
            <img src={qrImage} alt={`Verification QR for ${member.memberId || 'member'}`} />
          </div>
        )}
        {printSide === 'back' && design.declarationEnabled && design.declarationText.trim() && (
          <div
            className={styles.declaration}
            style={{
              ...elementStyleFor(printSide, 'declaration', member),
              fontSize: `${design.declarationFontSize}px`,
              lineHeight: design.declarationLineSpacing,
              textAlign: design.declarationAlignment,
            }}
          >
            {design.declarationText}
          </div>
        )}
        {printSide === 'back' && (
          <>
            <div
              className={styles.chairmanSignature}
              style={{ ...elementStyleFor(printSide, 'chairmanSignature', member), textAlign: design.authorizationAlignment }}
            >
              {chairmanSignature
                ? <img src={chairmanSignature} alt="All India Chairman signature" />
                : <div className={styles.signaturePlaceholder} />}
              <span>Signature of All India Chairman</span>
            </div>
            {officialSeal && (
              <img
                className={styles.officialSeal}
                src={officialSeal}
                alt="Official Human Rights Affairs Trust seal"
                style={elementStyleFor(printSide, 'seal', member)}
              />
            )}
            <div className={styles.authorizationArea} style={{ ...elementStyleFor(printSide, 'authorization', member), textAlign: design.authorizationAlignment }}>
              <strong>ALL INDIA CHAIRMAN</strong>
              <span>HUMAN RIGHTS AFFAIRS TRUST<br />OFFICIAL AUTHORIZATION</span>
            </div>
          </>
        )}
        {printFields.map((fieldId, index) => {
          const value = memberValue(member, fieldId)
          const signature = textValue(member.signatureUrl) || textValue(member.signature)
          const image = fieldId === 'photo' ? photoForMember(member) : fieldId === 'signature' && /^(data:image\/|https?:\/\/)/i.test(signature) ? signature : ''
          const geometry = elementGeometry(printSide, fieldId, index, member)
          if (!geometry.visible) return null
          if (fieldId !== 'photo' && fieldId !== 'signature' && !value) return null
          if ((fieldId === 'photo' || fieldId === 'signature') && !image && !value) return null
          const position = fieldId === 'name'
            ? memberNamePosition
            : isPosition(sidePositions[fieldId]) ? sidePositions[fieldId]! : defaultPosition(printSide, fieldId, index)
          const label = FIELD_OPTIONS.find(option => option.id === fieldId)?.label || ''
          return (
            <div
              key={fieldId}
              className={`${styles.cardField} ${fieldId === 'photo' ? styles.photoField : ''} ${fieldId === 'signature' ? styles.signatureField : ''}`}
              style={{
                ...elementStyleFor(printSide, fieldId, member),
                color: printStyles.text, fontSize: `${printStyles.fontSize}px`,
                lineHeight: printStyles.spacing, textAlign: fieldId === 'name' ? memberNameStyle.alignment : printStyles.alignment,
                maxWidth: fieldId === 'name'
                  ? `${memberNameStyle.width}%`
                  : printSide === 'back'
                  ? fieldId === 'address' ? '60%' : fieldId === 'phone' ? '30%' : fieldId === 'joiningDate' ? '28%' : fieldId === 'validity' ? '30%' : undefined
                  : undefined,
                ...(fieldId === 'name' ? { width: `${memberNameStyle.width}%` } : {}),
              }}
            >
              {fieldId === 'photo'
                ? image && <img src={image} alt="" draggable={false} />
                : fieldId === 'signature'
                  ? image ? <img src={image} alt="Authorized signature" draggable={false} /> : signature
                  : <><strong>{label}</strong><span style={fieldId === 'name' ? memberNameTextStyle(memberNameStyle, value, position.y, printStyles.fontSize) : undefined}>{fieldId === 'name' ? formatMemberName(value, memberNameStyle.casing) : value}</span></>}
            </div>
          )
        })}
        {design.duplicates[printSide].map(duplicate => renderDuplicate(member, printSide, duplicate, false))}
      </div>
    )
  }

  if (authLoading || !user || permissionLoading || !permitted) {
    return <div className="flex min-h-[60vh] items-center justify-center"><Loader2 className="h-8 w-8 animate-spin text-accent" /></div>
  }

  return (
    <main ref={pageRef} data-history-version={historyVersion} className={`${styles.printPage} min-h-screen bg-slate-50 p-4 text-slate-900 md:p-8`}>
    <div className={styles.screenOnly}>
        <header className="mb-6 flex flex-col gap-3 md:flex-row md:items-end md:justify-between">
          <div>
            <p className="text-xs font-bold uppercase tracking-[0.2em] text-red-700">Members Registry</p>
            <h1 className="mt-1 text-2xl font-black text-[#001f54] md:text-3xl">Create Identity Card</h1>
            <p className="mt-1 text-sm text-slate-500">Build and print CR80 double-sided member cards. Designs are saved locally; registry records remain unchanged.</p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" disabled={!undoStackRef.current.length} onClick={undoDesign}><Undo2 className="mr-2 h-4 w-4" />Undo</Button>
            <Button variant="outline" disabled={!redoStackRef.current.length} onClick={redoDesign}><Redo2 className="mr-2 h-4 w-4" />Redo</Button>
            <Button variant="outline" onClick={resetDesign}><RotateCcw className="mr-2 h-4 w-4" />Reset design</Button>
            <Button variant="outline" onClick={saveDesign}><Save className="mr-2 h-4 w-4" />Save design</Button>
            <Button onClick={printCards} disabled={!selectedMembers.length || photosLoading || qrPreparing} className="bg-[#001f54]">
              {qrPreparing ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Printer className="mr-2 h-4 w-4" />}
              {qrPreparing ? 'Preparing cards…' : 'Download PDF / Print'}
            </Button>
          </div>
        </header>

        <section className="mb-5 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
          <div className="mb-3 flex items-center justify-between gap-3">
            <div>
              <h2 className="font-bold">Select registered members</h2>
              <p className="text-xs text-slate-500">Search by member ID or name. Select multiple for bulk duplex output.</p>
            </div>
            {membersLoading && <Loader2 className="h-5 w-5 animate-spin text-slate-500" />}
          </div>
          <div className="relative">
            <Search className="absolute left-3 top-3 h-4 w-4 text-slate-400" />
            <Input value={search} onChange={event => setSearch(event.target.value)} placeholder="Search name or Member ID" className="pl-9" />
          </div>
          {selectedMembers.length > 0 && (
            <div className="mt-3 flex flex-wrap gap-2">
              {selectedMembers.map(member => (
                <button key={member.id} onClick={() => setSelectedIds(ids => ids.filter(id => id !== member.id))} className="inline-flex items-center gap-1 rounded-full bg-blue-50 px-3 py-1 text-xs font-semibold text-blue-900">
                  {member.name || member.memberId || 'Member'} <X className="h-3 w-3" />
                </button>
              ))}
              <button onClick={() => setSelectedIds([])} className="text-xs font-semibold text-red-700">Clear selection</button>
            </div>
          )}
          <div className="mt-3 max-h-48 overflow-auto rounded-xl border border-slate-100">
            {filteredMembers.length ? filteredMembers.map(member => (
              <label key={member.id} className="flex cursor-pointer items-center gap-3 border-b border-slate-100 px-3 py-2.5 last:border-0 hover:bg-slate-50">
                <Checkbox checked={selectedIds.includes(member.id)} onCheckedChange={checked => setSelectedIds(ids => checked ? [...ids, member.id] : ids.filter(id => id !== member.id))} />
                <span className="min-w-0 flex-1 truncate text-sm font-medium">{member.name || 'Unnamed member'}</span>
                <span className="font-mono text-xs text-slate-500">{member.memberId || member.id}</span>
              </label>
            )) : <p className="p-4 text-sm text-slate-500">{membersLoading ? 'Loading the live registry…' : membersError ? 'Member records are unavailable.' : 'No matching registered members.'}</p>}
          </div>
        </section>

        <div className="grid gap-5 xl:grid-cols-[minmax(0,1.1fr)_minmax(340px,0.9fr)]">
          <section className="min-w-0 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm md:p-5">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
              <div className="flex gap-2">
                {(['front', 'back'] as Side[]).map(item => (
                  <Button key={item} variant={side === item ? 'default' : 'outline'} onClick={() => { setSide(item); setSelectedElement(null); setSelectedDuplicateId(null) }} className={side === item ? 'bg-[#001f54]' : ''}>
                    {item === 'front' ? 'Front side' : 'Back side'}
                  </Button>
                ))}
              </div>
              <span className="text-xs font-semibold uppercase tracking-wide text-slate-500">CR80 · 85.6 × 54 mm · Landscape</span>
            </div>
            <div className="flex justify-center overflow-hidden rounded-xl bg-slate-100 p-3 md:p-5">
              <div
                ref={cardRef}
                className={styles.card}
                style={{ backgroundColor: currentStyle.background, borderColor: currentStyle.border, borderWidth: `${currentStyle.borderWidth}px`, fontFamily: currentStyle.font }}
                tabIndex={0}
                onKeyDown={handleCardKeyDown}
                onPointerDown={event => {
                  if (event.target === event.currentTarget) {
                    setSelectedElement(null)
                    setSelectedDuplicateId(null)
                  }
                }}
                onPointerMove={updatePosition}
                onPointerUp={() => {
                  setMovingElement(null)
                  setMovingDuplicateId(null)
                  setResizeState(null)
                  setAlignmentGuides({ x: null, y: null })
                  finishHistoryGroup()
                }}
                onPointerCancel={() => {
                  setMovingElement(null)
                  setMovingDuplicateId(null)
                  setResizeState(null)
                  setAlignmentGuides({ x: null, y: null })
                  finishHistoryGroup()
                }}
              >
                <div className={`${styles.brandStripe} ${styles.draggable}`} onPointerDown={event => beginElementMove(event, 'brandStripe')} style={elementStyleFor(side, 'brandStripe', activeMember)} />
                <div className={`${styles.registration} ${styles.draggable}`} onPointerDown={event => beginElementMove(event, 'registration')} style={elementStyleFor(side, 'registration', activeMember)}>Registered by (Govt. of India), NITI Aayog · Reg. No. WB/2025/0762605</div>
                {(() => {
                  return <img className={`${styles.logo} ${styles.draggable}`} src="/HRAT%20Logo%20Transparent.png" alt="Human Rights Affairs Trust logo" draggable={false} onPointerDown={event => beginElementMove(event, 'logo')} style={{ ...elementStyleFor(side, 'logo', activeMember), objectFit: 'contain' }} />
                })()}
                {(() => {
                  return <div className={`${styles.orgName} ${styles.draggable}`} onPointerDown={event => beginElementMove(event, 'brandName')} style={{ ...elementStyleFor(side, 'brandName', activeMember), fontSize: `${design.brandFontSize}px` }}>HUMAN RIGHTS AFFAIRS TRUST</div>
                })()}
                <div className={`${styles.website} ${styles.draggable}`} onPointerDown={event => beginElementMove(event, 'website')} style={elementStyleFor(side, 'website', activeMember)}>www.humanrightsaffairs.org</div>
                {design.qrEnabled && design.qrSide === side && activeMember && (design.qrMode === 'uploaded' ? design.uploadedQrData : qrImages[activeMember.id]) && (() => {
                  return (
                    <div
                      className={`${styles.qrCode} ${styles.draggable}`}
                      onPointerDown={event => beginElementMove(event, 'qr')}
                      style={elementStyleFor(side, 'qr', activeMember)}
                      title="Drag to reposition QR code"
                    >
                      <img src={design.qrMode === 'uploaded' ? design.uploadedQrData : qrImages[activeMember.id]} alt="Membership verification QR code" draggable={false} />
                    </div>
                  )
                })()}
                {side === 'back' && design.declarationEnabled && design.declarationText.trim() && (() => {
                  return (
                    <div
                      className={`${styles.declaration} ${styles.draggable}`}
                      onPointerDown={event => beginElementMove(event, 'declaration')}
                      style={{
                        ...elementStyleFor(side, 'declaration', activeMember),
                        fontSize: `${design.declarationFontSize}px`,
                        lineHeight: design.declarationLineSpacing,
                        textAlign: design.declarationAlignment,
                      }}
                    >
                      {design.declarationText}
                    </div>
                  )
                })()}
                {side === 'back' && (() => {
                  return (
                    <>
                      <div
                        className={`${styles.chairmanSignature} ${styles.draggable}`}
                        onPointerDown={event => beginElementMove(event, 'chairmanSignature')}
                        style={{ ...elementStyleFor(side, 'chairmanSignature', activeMember), textAlign: design.authorizationAlignment }}
                        title="Drag Chairman signature block to reposition"
                      >
                        {chairmanSignature
                          ? <img src={chairmanSignature} alt="All India Chairman signature preview" draggable={false} />
                          : <div className={styles.signaturePlaceholder}>Upload chairman signature</div>}
                        <span>Signature of All India Chairman</span>
                      </div>
                      {officialSeal
                        ? <img
                            className={`${styles.officialSeal} ${styles.draggable}`}
                            src={officialSeal}
                            alt="Official Human Rights Affairs Trust seal preview"
                            draggable={false}
                            onPointerDown={event => beginElementMove(event, 'seal')}
                            style={elementStyleFor(side, 'seal', activeMember)}
                          />
                        : <div
                            className={`${styles.sealPlaceholder} ${styles.draggable}`}
                            onPointerDown={event => beginElementMove(event, 'seal')}
                            style={elementStyleFor(side, 'seal', activeMember)}
                            title="Upload official Trust seal"
                          >Official Trust Seal</div>}
                      <div className={`${styles.authorizationArea} ${styles.draggable}`} onPointerDown={event => beginElementMove(event, 'authorization')} style={{ ...elementStyleFor(side, 'authorization', activeMember), textAlign: design.authorizationAlignment }}>
                        <strong>ALL INDIA CHAIRMAN</strong>
                        <span>HUMAN RIGHTS AFFAIRS TRUST<br />OFFICIAL AUTHORIZATION</span>
                      </div>
                    </>
                  )
                })()}
                {activeMember ? design.fields[side].map((fieldId, index) => {
                  const value = memberValue(activeMember, fieldId)
                  const memberNameStyle = nameStyleFor(side, activeMember.id)
                  const signature = textValue(activeMember.signatureUrl) || textValue(activeMember.signature)
                  const image = fieldId === 'photo' ? photoForMember(activeMember) : fieldId === 'signature' && /^(data:image\/|https?:\/\/)/i.test(signature) ? signature : ''
                  const geometry = elementGeometry(side, fieldId, index, activeMember)
                  if (!geometry.visible) return null
                  if (fieldId !== 'photo' && fieldId !== 'signature' && !value) return null
                  if ((fieldId === 'photo' || fieldId === 'signature') && !image && !value) return null
                  const position = fieldId === 'name' ? currentNamePosition : positionFor(fieldId, index)
                  const label = FIELD_OPTIONS.find(option => option.id === fieldId)?.label || ''
                  return (
                    <div
                      key={fieldId}
                      className={`${styles.cardField} ${styles.draggable} ${fieldId === 'photo' ? styles.photoField : ''} ${fieldId === 'signature' ? styles.signatureField : ''}`}
                      onPointerDown={event => beginElementMove(event, fieldId)}
                      style={{
                        ...elementStyleFor(side, fieldId, activeMember),
                        color: currentStyle.text,
                        fontSize: `${currentStyle.fontSize}px`,
                        lineHeight: currentStyle.spacing,
                        textAlign: fieldId === 'name' ? memberNameStyle.alignment : currentStyle.alignment,
                        maxWidth: fieldId === 'name'
                          ? `${memberNameStyle.width}%`
                          : side === 'back'
                          ? fieldId === 'address' ? '60%' : fieldId === 'phone' ? '30%' : fieldId === 'joiningDate' ? '28%' : fieldId === 'validity' ? '30%' : undefined
                          : undefined,
                        ...(fieldId === 'name' ? { width: `${memberNameStyle.width}%` } : {}),
                      }}
                      title="Drag to reposition"
                    >
                      {fieldId === 'photo'
                        ? image ? <img src={image} alt="Member portrait" draggable={false} /> : <UserRound className="h-8 w-8" />
                        : fieldId === 'signature'
                          ? image ? <img src={image} alt="Member signature" draggable={false} /> : signature
                          : <><strong>{label}</strong><span style={fieldId === 'name' ? memberNameTextStyle(memberNameStyle, value, position.y, currentStyle.fontSize) : undefined}>{fieldId === 'name' ? formatMemberName(value, memberNameStyle.casing) : value}</span></>}
                    </div>
                  )
                }) : <div className={styles.emptyCard}><UserRound className="h-8 w-8" /><span>Select a registered member to preview</span></div>}
                {activeMember && design.duplicates[side].map(duplicate => renderDuplicate(activeMember, side, duplicate, true))}
                {design.grid[side].visible && (
                  <div
                    className={styles.gridOverlay}
                    aria-hidden="true"
                    style={{
                      backgroundSize: `${design.grid[side].spacingCm / 8.56 * 100}% ${design.grid[side].spacingCm / 5.4 * 100}%`,
                    }}
                  />
                )}
                <div className={styles.safeMargin} aria-hidden="true" />
                {alignmentGuides.x !== null && <div className={styles.alignmentGuideVertical} style={{ left: `${alignmentGuides.x}%` }} />}
                {alignmentGuides.y !== null && <div className={styles.alignmentGuideHorizontal} style={{ top: `${alignmentGuides.y}%` }} />}
                {selectedElement && (() => {
                  const geometry = selectedGeometry()
                  if (!geometry) return null
                  if (!geometry.visible) return null
                  const coordinates = `X ${((geometry.x / 100) * 8.56).toFixed(2)} cm · Y ${((geometry.y / 100) * 5.4).toFixed(2)} cm`
                  return (
                    <div
                      className={styles.selectionFrame}
                      style={{
                        left: `${geometry.x}%`,
                        top: `${geometry.y}%`,
                        width: `${geometry.width}%`,
                        height: `${geometry.height}%`,
                        zIndex: 30,
                        transform: geometry.rotation ? `rotate(${geometry.rotation}deg)` : undefined,
                      }}
                      aria-label={`Selected ${selectedElement}: ${coordinates}`}
                    >
                      <span className={styles.selectionCoordinates}>{coordinates}</span>
                      {!geometry.locked && (['nw', 'ne', 'sw', 'se'] as ResizeState['corner'][]).map(corner => (
                        <button
                          key={corner}
                          type="button"
                          aria-label={`Resize ${selectedElement} from ${corner}`}
                          className={`${styles.resizeHandle} ${styles[`handle${corner.toUpperCase()}`]}`}
                          onPointerDown={event => beginElementResize(event, selectedElement, corner, selectedDuplicateId || undefined)}
                        />
                      ))}
                    </div>
                  )
                })()}
              </div>
            </div>
            <p className="mt-2 text-center text-xs text-slate-500">Drag logo or card fields to position them. Empty selected member fields are omitted on the printed card.</p>

            <section className="mt-4 rounded-xl border border-slate-200 bg-white p-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h3 className="text-sm font-bold">{side === 'front' ? 'Front' : 'Back'} canvas grid</h3>
                <div className="flex flex-wrap items-center gap-4 text-xs font-semibold">
                  <label className="flex items-center gap-2">
                    <Checkbox checked={design.grid[side].visible} onCheckedChange={checked => updateDesign(current => ({
                      ...current, grid: { ...current.grid, [side]: { ...current.grid[side], visible: checked === true } },
                    }))} />
                    Show grid
                  </label>
                  <label className="flex items-center gap-2">
                    <Checkbox checked={design.grid[side].snap} onCheckedChange={checked => updateDesign(current => ({
                      ...current, grid: { ...current.grid, [side]: { ...current.grid[side], snap: checked === true } },
                    }))} />
                    Snap to grid
                  </label>
                </div>
              </div>
              <label className="mt-3 block text-xs font-semibold">
                Grid spacing: {design.grid[side].spacingCm.toFixed(1)} cm
                <input
                  type="range"
                  min="0.1"
                  max="1"
                  step="0.1"
                  value={design.grid[side].spacingCm}
                  onChange={event => updateDesign(current => ({
                    ...current,
                    grid: { ...current.grid, [side]: { ...current.grid[side], spacingCm: Number(event.target.value) } },
                  }))}
                  className="mt-2 w-full accent-[#001f54]"
                />
              </label>
              <p className="mt-2 text-[11px] text-slate-500">The grid and safe-margin guides are editor-only and never print.</p>
            </section>

            {selectedElement && (() => {
              const geometry = selectedGeometry()
              if (!geometry) return null
              const updateGeometry = (patch: Partial<ElementSettings>) => updateSelectedSettings(patch)
              const position = { x: geometry.x, y: geometry.y }
              const visible = geometry.visible
              const selectedDuplicate = selectedDuplicateId
                ? design.duplicates[side].find(item => item.id === selectedDuplicateId)
                : undefined
              return (
                <section className="mt-4 rounded-xl border border-blue-200 bg-blue-50/50 p-3">
                  <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h3 className="text-sm font-bold">Selected: {FIELD_OPTIONS.find(field => field.id === selectedElement)?.label || selectedElement}</h3>
                      <p className="text-[11px] text-slate-500">Position and size use the physical CR80 card dimensions.</p>
                    </div>
                    <div className="flex flex-wrap gap-1">
                      <Button size="sm" variant="outline" onClick={() => {
                        const highest = Math.max(geometry.layer, ...ELEMENT_IDS.map(element => elementGeometry(side, element, 0, activeMember).layer), ...design.duplicates[side].map(item => item.layer))
                        updateGeometry({ layer: Math.min(20, highest + 1) })
                      }}>Bring to front</Button>
                      <Button size="sm" variant="outline" onClick={() => {
                        const lowest = Math.min(geometry.layer, ...ELEMENT_IDS.map(element => elementGeometry(side, element, 0, activeMember).layer), ...design.duplicates[side].map(item => item.layer))
                        updateGeometry({ layer: Math.max(-10, lowest - 1) })
                      }}>Send to back</Button>
                      <Button size="sm" variant="outline" onClick={() => {
                        const id = crypto.randomUUID()
                        const duplicate: DuplicateElement = {
                          id,
                          source: selectedElement,
                          position: { x: Math.min(100 - geometry.width, geometry.x + 2), y: Math.min(100 - geometry.height, geometry.y + 2) },
                          width: geometry.width,
                          height: geometry.height,
                          rotation: geometry.rotation,
                          layer: Math.min(20, geometry.layer + 1),
                          visible: true,
                          locked: false,
                        }
                        updateDesign(current => ({ ...current, duplicates: { ...current.duplicates, [side]: [...current.duplicates[side], duplicate] } }))
                        setSelectedDuplicateId(id)
                      }}>Duplicate</Button>
                      <Button size="sm" variant="outline" onClick={() => {
                        if (selectedDuplicate) {
                          updateDesign(current => ({ ...current, duplicates: { ...current.duplicates, [side]: current.duplicates[side].filter(item => item.id !== selectedDuplicate.id) } }))
                          setSelectedDuplicateId(null)
                          setSelectedElement(null)
                        } else if (FIELD_OPTIONS.some(field => field.id === selectedElement)) {
                          toggleField(selectedElement as FieldId, false)
                        } else {
                          updateGeometry({ visible: false })
                        }
                      }}>
                        <Trash2 className="mr-1 h-3.5 w-3.5" />Delete
                      </Button>
                    </div>
                  </div>
                  <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                    <label className="text-[11px] font-semibold">X position (cm)
                      <Input type="number" min="0" max="8.56" step="0.01" value={((position.x / 100) * 8.56).toFixed(2)} onChange={event => setSelectedPosition({ ...position, x: Math.min(100 - geometry.width, Math.max(0, Number(event.target.value) / 8.56 * 100)) })} className="mt-1 h-9" />
                    </label>
                    <label className="text-[11px] font-semibold">Y position (cm)
                      <Input type="number" min="0" max="5.4" step="0.01" value={((position.y / 100) * 5.4).toFixed(2)} onChange={event => setSelectedPosition({ ...position, y: Math.min(100 - geometry.height, Math.max(0, Number(event.target.value) / 5.4 * 100)) })} className="mt-1 h-9" />
                    </label>
                    <label className="text-[11px] font-semibold">Width (cm)
                      <Input type="number" min="0.3" max="8.56" step="0.01" value={((geometry.width / 100) * 8.56).toFixed(2)} onChange={event => {
                        const width = Math.min(100, Math.max(3, Number(event.target.value) / 8.56 * 100))
                        if (selectedDuplicate) updateDuplicate(selectedDuplicate.id, { width })
                        else if (selectedElement === 'name') updateMemberNameStyle({ width: Math.min(92, Math.max(20, width)) })
                        else updateGeometry({ width })
                      }} className="mt-1 h-9" />
                    </label>
                    <label className="text-[11px] font-semibold">Height (cm)
                      <Input type="number" min="0.3" max="5.4" step="0.01" value={((geometry.height / 100) * 5.4).toFixed(2)} onChange={event => updateGeometry({ height: Math.min(100, Math.max(3, Number(event.target.value) / 5.4 * 100)) })} className="mt-1 h-9" />
                    </label>
                    <label className="text-[11px] font-semibold">Rotation: {geometry.rotation}°
                      <input type="range" min="-180" max="180" value={geometry.rotation} onChange={event => updateGeometry({ rotation: Number(event.target.value) })} className="mt-2 w-full accent-[#001f54]" />
                    </label>
                    <label className="text-[11px] font-semibold">Layer order
                      <Input type="number" min="-10" max="20" value={geometry.layer} onChange={event => updateGeometry({ layer: Math.min(20, Math.max(-10, Number(event.target.value))) })} className="mt-1 h-9" />
                    </label>
                    <label className="flex items-center gap-2 self-end text-xs font-semibold">
                      <Checkbox checked={visible} onCheckedChange={checked => updateGeometry({ visible: checked === true })} />
                      Visible on this side
                    </label>
                    <label className="flex items-center gap-2 self-end text-xs font-semibold">
                      <Checkbox checked={geometry.locked} onCheckedChange={checked => updateGeometry({ locked: checked === true })} />
                      Lock position
                    </label>
                  </div>
                </section>
              )
            })()}

            <section className="mt-4 rounded-xl border border-slate-200 bg-slate-50 p-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h3 className="text-sm font-bold">Member photograph</h3>
                  <p className="text-xs text-slate-500">
                    {activeMember ? `Card-specific upload for ${activeMember.memberId || activeMember.name || 'selected member'}` : 'Select a member to upload or choose a photograph.'}
                  </p>
                </div>
                <input
                  ref={photoInputRef}
                  type="file"
                  accept="image/jpeg,image/png,image/webp,.jpg,.jpeg,.png,.webp"
                  onChange={handlePhotoSelection}
                  className="hidden"
                />
                <div className="flex flex-wrap gap-2">
                  <Button variant="outline" disabled={!activeMember || photoUploading} onClick={() => photoInputRef.current?.click()}>
                    {photoUploading ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Upload className="mr-2 h-4 w-4" />}
                    Upload Photograph
                  </Button>
                  {activeMember && cardPhotos[activeMember.id] && (
                    <Button variant="outline" disabled={photoUploading} onClick={removeCardPhoto}>
                      <Trash2 className="mr-2 h-4 w-4" />Remove card photo
                    </Button>
                  )}
                </div>
              </div>
              {activeMember && (
                <div className="mt-3 flex flex-wrap gap-2">
                  <Button
                    size="sm"
                    variant={(photoSourceByMember[activeMember.id] || (cardPhotos[activeMember.id] ? 'card' : 'registry')) === 'registry' ? 'default' : 'outline'}
                    disabled={!memberImage(activeMember)}
                    onClick={() => setPhotoSourceByMember(current => ({ ...current, [activeMember.id]: 'registry' }))}
                  >
                    Use Members Registry photo
                  </Button>
                  {cardPhotos[activeMember.id] && (
                    <Button
                      size="sm"
                      variant={photoSourceByMember[activeMember.id] === 'card' || !photoSourceByMember[activeMember.id] ? 'default' : 'outline'}
                      onClick={() => setPhotoSourceByMember(current => ({ ...current, [activeMember.id]: 'card' }))}
                    >
                      Use uploaded card photo
                    </Button>
                  )}
                  {photosLoading && <span className="self-center text-xs text-slate-500">Loading card photo…</span>}
                </div>
              )}
              {cropSource && (
                <div className={styles.cropOverlay} role="dialog" aria-modal="true" aria-labelledby="crop-photo-title">
                  <div className={styles.cropDialog}>
                    <h3 id="crop-photo-title" className="text-lg font-bold text-[#001f54]">Crop member photograph</h3>
                    <p className="mb-3 text-xs text-slate-500">Drag the crop controls below. The saved portrait is 600 × 760 pixels.</p>
                    <div className={styles.cropFrame}>
                      <img
                        src={cropSource}
                        alt="Photograph crop preview"
                        onLoad={event => setCropImageReady(event.currentTarget.naturalWidth > 0 && event.currentTarget.naturalHeight > 0)}
                        onError={() => {
                          setCropImageReady(false)
                          toast({ variant: 'destructive', title: 'Photograph could not be processed', description: 'Choose a valid JPG, PNG, or WEBP image.' })
                        }}
                        style={{ objectPosition: `${cropX}% ${cropY}%`, transform: `scale(${cropZoom})` }}
                      />
                    </div>
                    <div className="mt-4 grid gap-3 sm:grid-cols-3">
                      <label className="text-xs font-semibold">Horizontal crop
                        <input type="range" min="0" max="100" value={cropX} onChange={event => setCropX(Number(event.target.value))} className="mt-1 w-full accent-[#001f54]" />
                      </label>
                      <label className="text-xs font-semibold">Vertical crop
                        <input type="range" min="0" max="100" value={cropY} onChange={event => setCropY(Number(event.target.value))} className="mt-1 w-full accent-[#001f54]" />
                      </label>
                      <label className="text-xs font-semibold">Zoom: {cropZoom.toFixed(1)}×
                        <input type="range" min="1" max="3" step="0.1" value={cropZoom} onChange={event => setCropZoom(Number(event.target.value))} className="mt-1 w-full accent-[#001f54]" />
                      </label>
                    </div>
                    <div className="mt-4 flex justify-end gap-2">
                      <Button variant="outline" disabled={photoUploading} onClick={closeCropEditor}>Cancel</Button>
                      <Button
                        disabled={!cropFile || !cropImageReady || !activeMember || !textValue(activeMember.memberId) || !db || !user?.email || photoUploading}
                        onClick={saveCroppedPhoto}
                        className="bg-[#001f54] font-semibold hover:bg-[#0b2f6d]"
                      >
                        {photoUploading && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                        Upload Photograph
                      </Button>
                    </div>
                  </div>
                </div>
              )}
            </section>

            <section className="mt-4 rounded-xl border border-blue-100 bg-blue-50/50 p-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2">
                  <Checkbox
                    id="identity-card-qr-enabled"
                    checked={design.qrEnabled}
                    onCheckedChange={checked => updateDesign(current => ({ ...current, qrEnabled: checked === true }))}
                  />
                  <Label htmlFor="identity-card-qr-enabled" className="font-bold">Enable membership verification QR</Label>
                </div>
                <Button variant="outline" size="sm" disabled={!activeMember || !qrImages[activeMember.id] || qrPreparing} onClick={regenerateQrCode}>
                  Regenerate selected member QR
                </Button>
              </div>
              {design.qrEnabled && (
                <div className="mt-3 space-y-3">
                  <input ref={qrInputRef} type="file" accept="image/png,image/jpeg,image/webp,.png,.jpg,.jpeg,.webp" onChange={uploadQrImage} className="hidden" />
                  <div className="flex flex-wrap gap-2">
                    <Button size="sm" variant={design.qrMode === 'automatic' ? 'default' : 'outline'} onClick={() => updateDesign(current => ({ ...current, qrMode: 'automatic' }))}>
                      Use automatically generated QR
                    </Button>
                    <Button size="sm" variant={design.qrMode === 'uploaded' ? 'default' : 'outline'} disabled={!design.uploadedQrData} onClick={() => updateDesign(current => ({ ...current, qrMode: 'uploaded' }))}>
                      Use uploaded QR
                    </Button>
                    <Button size="sm" variant="outline" disabled={qrUploading} onClick={() => qrInputRef.current?.click()}>
                      {qrUploading ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Upload className="mr-2 h-4 w-4" />}
                      {design.uploadedQrData ? 'Replace QR code' : 'Upload QR code'}
                    </Button>
                    {design.uploadedQrData && <Button size="sm" variant="outline" disabled={qrUploading} onClick={removeQrImage}><Trash2 className="mr-2 h-4 w-4" />Remove uploaded QR</Button>}
                  </div>
                  {design.uploadedQrData && (
                    <div className="flex items-center gap-3 rounded-lg border border-slate-200 bg-white p-2">
                      <img src={design.uploadedQrData} alt="Uploaded QR code preview" className="h-16 w-16 object-contain" />
                      <p className="text-xs text-slate-600">
                        {design.uploadedQrVerified
                          ? 'Verified: this image contains an official membership verification URL.'
                          : 'Unverified image. It can print, but no official verification URL was confirmed by this browser.'}
                      </p>
                    </div>
                  )}
                  <div className="grid gap-3 sm:grid-cols-2">
                    <label className="text-xs font-semibold">QR placement side
                      <select value={design.qrSide} onChange={event => updateDesign(current => ({ ...current, qrSide: event.target.value as Side }))} className="mt-1 h-10 w-full rounded-md border border-slate-200 bg-white px-3 text-sm">
                        <option value="front">Front side</option>
                        <option value="back">Back side</option>
                      </select>
                    </label>
                    <label className="text-xs font-semibold">QR size: {design.qrSize}%
                      <input type="range" min="16" max="30" value={design.qrSize} onChange={event => updateDesign(current => {
                        const qrSize = Number(event.target.value)
                        const qrX = Math.min(100 - qrSize - 1, current.positions.front.qr?.x ?? 100 - qrSize - 3)
                        const qrY = Math.min(100 - (qrSize * 85.6 / 54) - 1, current.positions.front.qr?.y ?? 59)
                        const backX = Math.min(100 - qrSize - 1, current.positions.back.qr?.x ?? 100 - qrSize - 3)
                        const backY = Math.min(100 - (qrSize * 85.6 / 54) - 1, current.positions.back.qr?.y ?? 59)
                        return {
                          ...current,
                          qrSize,
                          positions: {
                            ...current.positions,
                            front: { ...current.positions.front, qr: { x: qrX, y: qrY } },
                            back: { ...current.positions.back, qr: { x: backX, y: backY } },
                          },
                        }
                      })} className="mt-2 w-full accent-[#001f54]" />
                    </label>
                  </div>
                </div>
              )}
              <p className="mt-2 text-xs text-slate-500">
                Each QR opens a token-based verification page showing only member ID, name, designation, and membership status.
                {design.qrEnabled && activeMember && qrTokens[activeMember.id] && ' A private token is stored for this member; regeneration revokes the prior link.'}
              </p>
            </section>

            <div className="mt-5 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              <div className="space-y-2"><Label>Background</Label><Input type="color" value={currentStyle.background} onChange={event => updateStyle({ background: event.target.value })} className="h-10 p-1" /></div>
              <div className="space-y-2"><Label>Card border</Label><Input type="color" value={currentStyle.border} onChange={event => updateStyle({ border: event.target.value })} className="h-10 p-1" /></div>
              <div className="space-y-2"><Label>Border width: {currentStyle.borderWidth}px</Label><input type="range" min="0" max="4" value={currentStyle.borderWidth} onChange={event => updateStyle({ borderWidth: Number(event.target.value) })} className="w-full accent-[#001f54]" /></div>
              <div className="space-y-2"><Label>Text color</Label><Input type="color" value={currentStyle.text} onChange={event => updateStyle({ text: event.target.value })} className="h-10 p-1" /></div>
              <div className="space-y-2"><Label>Font family</Label><select value={currentStyle.font} onChange={event => updateStyle({ font: event.target.value })} className="h-10 w-full rounded-md border border-slate-200 bg-white px-3 text-sm"><option>Arial</option><option>Georgia</option><option>Verdana</option><option>Tahoma</option><option>Courier New</option></select></div>
              <div className="space-y-2"><Label>Font size: {currentStyle.fontSize}px</Label><input type="range" min="6" max="20" value={currentStyle.fontSize} onChange={event => updateStyle({ fontSize: Number(event.target.value) })} className="w-full accent-[#001f54]" /></div>
              <div className="space-y-2"><Label>Text alignment</Label><select value={currentStyle.alignment} onChange={event => updateStyle({ alignment: event.target.value as SideStyle['alignment'] })} className="h-10 w-full rounded-md border border-slate-200 bg-white px-3 text-sm"><option value="left">Left</option><option value="center">Center</option><option value="right">Right</option></select></div>
              <div className="space-y-2"><Label>Field spacing: {currentStyle.spacing.toFixed(1)}×</Label><input type="range" min="0.6" max="2" step="0.1" value={currentStyle.spacing} onChange={event => updateStyle({ spacing: Number(event.target.value) })} className="w-full accent-[#001f54]" /></div>
              <div className="space-y-2"><Label>Logo size: {design.logoSize}%</Label><input type="range" min="7" max="22" value={design.logoSize} onChange={event => updateDesign(current => ({ ...current, logoSize: Number(event.target.value) }))} className="w-full accent-[#001f54]" /></div>
              <div className="space-y-2"><Label>Photograph size: {design.photoSize}%</Label><input type="range" min="10" max="29" value={design.photoSize} onChange={event => updateDesign(current => ({ ...current, photoSize: Number(event.target.value) }))} className="w-full accent-[#001f54]" /></div>
              <div className="space-y-2"><Label>Organization name size: {design.brandFontSize}px</Label><input type="range" min="7" max="20" value={design.brandFontSize} onChange={event => updateDesign(current => ({ ...current, brandFontSize: Number(event.target.value) }))} className="w-full accent-[#001f54]" /></div>
            </div>

            <section className="mt-5 rounded-xl border border-blue-100 bg-blue-50/40 p-4">
              <div className="mb-3 flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h2 className="font-bold">Member Name Customization · {side === 'front' ? 'Front' : 'Back'}</h2>
                  <p className="text-xs text-slate-500">These typography controls affect only the Member Name field.</p>
                  {activeMember && !design.fields[side].includes('name') && (
                    <p className="mt-1 text-xs font-medium text-amber-700">Add Full Name to this side’s field selection to preview it on the card.</p>
                  )}
                </div>
                <Button size="sm" variant="outline" onClick={resetMemberNameCustomization}>
                  <RotateCcw className="mr-1 h-3.5 w-3.5" />
                  {hasMemberNameOverride ? 'Reset member override' : 'Reset to default'}
                </Button>
              </div>

              <div className="mb-4 flex items-center gap-2">
                <Checkbox
                  id={`identity-card-name-override-${side}`}
                  checked={hasMemberNameOverride}
                  disabled={!activeMember}
                  onCheckedChange={checked => setMemberNameOverride(checked === true)}
                />
                <Label htmlFor={`identity-card-name-override-${side}`} className="font-semibold">
                  Customize {activeMember ? `${activeMember.name || activeMember.memberId || 'selected member'} only` : 'selected member only'}
                </Label>
              </div>

              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                <div className="space-y-2">
                  <Label htmlFor={`identity-card-name-size-${side}`}>Font size: {currentNameStyle.fontSize}px</Label>
                  <input
                    id={`identity-card-name-size-${side}`}
                    type="range"
                    min="5"
                    max="24"
                    step="0.5"
                    value={currentNameStyle.fontSize}
                    onChange={event => updateMemberNameStyle({ fontSize: Number(event.target.value) })}
                    className="w-full accent-[#001f54]"
                  />
                  <Input
                    type="number"
                    min="5"
                    max="24"
                    step="0.5"
                    aria-label="Member Name font size in pixels"
                    value={nameFontSizeInput}
                    onChange={event => {
                      const input = event.target.value
                      setNameFontSizeInput(input)
                      const value = Number(input)
                      if (input && Number.isFinite(value) && value >= 5 && value <= 24) updateMemberNameStyle({ fontSize: value })
                    }}
                    onBlur={() => {
                      const value = Number(nameFontSizeInput)
                      if (!nameFontSizeInput || !Number.isFinite(value) || value < 5 || value > 24) {
                        setNameFontSizeInput(String(currentNameStyle.fontSize))
                      } else {
                        updateMemberNameStyle({ fontSize: value })
                      }
                    }}
                    className="h-9"
                  />
                </div>

                <div className="space-y-2">
                  <Label htmlFor={`identity-card-name-color-${side}`}>Font color</Label>
                  <div className="flex items-center gap-2">
                    <Input
                      id={`identity-card-name-color-${side}`}
                      type="color"
                      value={currentNameStyle.color}
                      onChange={event => {
                        setNameColorInput(event.target.value)
                        updateMemberNameStyle({ color: event.target.value })
                      }}
                      className="h-10 w-14 p-1"
                    />
                    <Input
                      value={nameColorInput}
                      maxLength={7}
                      aria-label="Member Name HEX font color"
                      onChange={event => {
                        const color = event.target.value
                        setNameColorInput(color)
                        if (/^#[0-9a-f]{6}$/i.test(color)) updateMemberNameStyle({ color })
                      }}
                      onBlur={() => {
                        if (!/^#[0-9a-f]{6}$/i.test(nameColorInput)) setNameColorInput(currentNameStyle.color)
                      }}
                      className="h-9 font-mono uppercase"
                    />
                  </div>
                  <div className="flex gap-2" aria-label="Predefined Member Name colors">
                    {NAME_COLOR_PRESETS.map(color => (
                      <button
                        key={color}
                        type="button"
                        aria-label={`Set Member Name color to ${color}`}
                        title={color}
                        onClick={() => updateMemberNameStyle({ color })}
                        className="h-6 w-6 rounded-full border border-slate-300 shadow-sm"
                        style={{ backgroundColor: color }}
                      />
                    ))}
                  </div>
                </div>

                <label className="space-y-2 text-sm font-medium">
                  Font family
                  <select value={currentNameStyle.fontFamily} onChange={event => updateMemberNameStyle({ fontFamily: event.target.value })} className="h-10 w-full rounded-md border border-slate-200 bg-white px-3 text-sm">
                    {NAME_FONT_FAMILIES.map(font => <option key={font} value={font}>{font}</option>)}
                  </select>
                </label>

                <label className="space-y-2 text-sm font-medium">
                  Text alignment
                  <select value={currentNameStyle.alignment} onChange={event => updateMemberNameStyle({ alignment: event.target.value as Alignment })} className="h-10 w-full rounded-md border border-slate-200 bg-white px-3 text-sm">
                    <option value="left">Left</option><option value="center">Center</option><option value="right">Right</option>
                  </select>
                </label>

                <label className="space-y-2 text-sm font-medium">
                  Letter case
                  <select value={currentNameStyle.casing} onChange={event => updateMemberNameStyle({ casing: event.target.value as NameCasing })} className="h-10 w-full rounded-md border border-slate-200 bg-white px-3 text-sm">
                    <option value="as-entered">As entered</option><option value="title">Title Case</option><option value="uppercase">UPPERCASE</option>
                  </select>
                </label>

                <label className="space-y-2 text-sm font-medium">
                  Font weight
                  <select value={currentNameStyle.bold ? 'bold' : 'regular'} onChange={event => updateMemberNameStyle({ bold: event.target.value === 'bold' })} className="h-10 w-full rounded-md border border-slate-200 bg-white px-3 text-sm">
                    <option value="regular">Regular</option><option value="bold">Bold</option>
                  </select>
                </label>

                <div className="flex items-center gap-5">
                  <label className="flex items-center gap-2 text-sm font-medium">
                    <Checkbox checked={currentNameStyle.italic} onCheckedChange={checked => updateMemberNameStyle({ italic: checked === true })} />
                    Italic
                  </label>
                </div>

                <label className="space-y-1 text-xs font-semibold">
                  Letter spacing: {currentNameStyle.letterSpacing.toFixed(1)}px
                  <input type="range" min="-1" max="4" step="0.1" value={currentNameStyle.letterSpacing} onChange={event => updateMemberNameStyle({ letterSpacing: Number(event.target.value) })} className="w-full accent-[#001f54]" />
                </label>
                <label className="space-y-1 text-xs font-semibold">
                  Line height: {currentNameStyle.lineHeight.toFixed(1)}×
                  <input type="range" min="0.8" max="2" step="0.1" value={currentNameStyle.lineHeight} onChange={event => updateMemberNameStyle({ lineHeight: Number(event.target.value) })} className="w-full accent-[#001f54]" />
                </label>
                <label className="space-y-1 text-xs font-semibold">
                  Text width: {currentNameStyle.width}%
                  <input type="range" min="20" max="92" value={currentNameStyle.width} onChange={event => updateMemberNameStyle({ width: Number(event.target.value) })} className="w-full accent-[#001f54]" />
                </label>
                <label className="space-y-1 text-xs font-semibold">
                  Horizontal position: {Math.round(currentNamePosition.x)}%
                  <input type="range" min="0" max={currentNameMaxX} value={Math.min(currentNameMaxX, currentNamePosition.x)} onChange={event => updateMemberNamePosition({ x: Number(event.target.value) })} className="w-full accent-[#001f54]" />
                </label>
                <label className="space-y-1 text-xs font-semibold">
                  Vertical position: {Math.round(currentNamePosition.y)}%
                  <input type="range" min="0" max={currentNameMaxY} value={Math.min(currentNameMaxY, currentNamePosition.y)} onChange={event => updateMemberNamePosition({ y: Number(event.target.value) })} className="w-full accent-[#001f54]" />
                </label>
              </div>
            </section>

          </section>

          <aside className="space-y-5">
            <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
              <div className="mb-3 flex items-start justify-between gap-2">
                <div><h2 className="font-bold">{side === 'front' ? 'Front' : 'Back'} field selection</h2><p className="text-xs text-slate-500">Select fields, reorder by drag, or move to the other side.</p></div>
                <div className="flex gap-1">
                  <Button size="sm" variant="outline" onClick={() => updateDesign(current => ({ ...current, fields: { ...current.fields, [side]: FIELD_OPTIONS.map(field => field.id) } }))}>Select all</Button>
                  <Button size="sm" variant="outline" onClick={() => updateDesign(current => ({ ...current, fields: { ...current.fields, [side]: [] } }))}>Clear all</Button>
                </div>
              </div>
              <div className="space-y-1">
                {FIELD_OPTIONS.map(field => {
                  const checked = design.fields[side].includes(field.id)
                  return (
                    <div key={field.id} draggable={checked} onDragStart={() => setDraggedField(field.id)} onDragOver={event => event.preventDefault()} onDrop={() => reorderField(field.id)} className="flex items-center gap-2 rounded-lg border border-slate-100 px-2 py-2 hover:bg-slate-50">
                      <Checkbox checked={checked} onCheckedChange={value => toggleField(field.id, value === true)} aria-label={`Include ${field.label} on ${side}`} />
                      <span className="flex-1 cursor-grab text-sm">{field.label}</span>
                      {checked && <Button size="sm" variant="ghost" className="h-7 px-2 text-xs" onClick={() => moveFieldToSide(field.id, side === 'front' ? 'back' : 'front')}>Move to {side === 'front' ? 'back' : 'front'}</Button>}
                    </div>
                  )
                })}
              </div>
            </section>

            <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
              <div className="mb-3 flex items-center justify-between gap-2">
                <div>
                  <h2 className="font-bold">Back-side declaration & authorization</h2>
                  <p className="text-xs text-slate-500">These elements print on the back only.</p>
                </div>
                <Button size="sm" variant="outline" onClick={saveDesign}><Save className="mr-1 h-3.5 w-3.5" />Save as default</Button>
              </div>

              <div className="flex items-center gap-2">
                <Checkbox
                  id="identity-card-declaration-enabled"
                  checked={design.declarationEnabled}
                  onCheckedChange={checked => updateDesign(current => ({ ...current, declarationEnabled: checked === true }))}
                />
                <Label htmlFor="identity-card-declaration-enabled" className="font-bold">Show declaration on back</Label>
              </div>
              <textarea
                value={design.declarationText}
                maxLength={500}
                disabled={!design.declarationEnabled}
                onChange={event => updateDesign(current => ({ ...current, declarationText: event.target.value }))}
                aria-label="Editable back-side declaration"
                className="mt-3 min-h-32 w-full rounded-lg border border-slate-200 bg-white p-3 text-xs leading-relaxed disabled:bg-slate-100"
              />
              <p className="mt-1 text-right text-[10px] text-slate-400">{design.declarationText.length}/500 characters</p>
              <div className="mt-3 grid gap-3 sm:grid-cols-2">
                <label className="text-xs font-semibold">Declaration font: {design.declarationFontSize}px
                  <input type="range" min="5" max="7" step="0.5" value={design.declarationFontSize} disabled={!design.declarationEnabled} onChange={event => updateDesign(current => ({ ...current, declarationFontSize: Number(event.target.value) }))} className="mt-2 w-full accent-[#001f54]" />
                </label>
                <label className="text-xs font-semibold">Line spacing: {design.declarationLineSpacing.toFixed(1)}×
                  <input type="range" min="1" max="1.4" step="0.1" value={design.declarationLineSpacing} disabled={!design.declarationEnabled} onChange={event => updateDesign(current => ({ ...current, declarationLineSpacing: Number(event.target.value) }))} className="mt-2 w-full accent-[#001f54]" />
                </label>
                <label className="text-xs font-semibold">Declaration alignment
                  <select value={design.declarationAlignment} disabled={!design.declarationEnabled} onChange={event => updateDesign(current => ({ ...current, declarationAlignment: event.target.value as Alignment }))} className="mt-1 h-10 w-full rounded-md border border-slate-200 bg-white px-3 text-sm disabled:bg-slate-100">
                    <option value="left">Left</option><option value="center">Center</option><option value="right">Right</option>
                  </select>
                </label>
                <label className="text-xs font-semibold">Signature / authorization alignment
                  <select value={design.authorizationAlignment} onChange={event => updateDesign(current => ({ ...current, authorizationAlignment: event.target.value as Alignment }))} className="mt-1 h-10 w-full rounded-md border border-slate-200 bg-white px-3 text-sm">
                    <option value="left">Left</option><option value="center">Center</option><option value="right">Right</option>
                  </select>
                </label>
              </div>

              <div className="mt-5 grid gap-4 border-t border-slate-100 pt-4 md:grid-cols-2">
                <div className="rounded-xl border border-slate-100 p-3">
                  <h3 className="text-sm font-bold">All India Chairman signature</h3>
                  <p className="mt-1 text-[11px] text-slate-500">Shared across cards. Transparent PNG is preserved.</p>
                  <div className="mt-2 flex h-16 items-center justify-center rounded-lg bg-slate-50 p-2">
                    {chairmanSignature
                      ? <img src={chairmanSignature} alt="Chairman signature preview" className={styles.assetPreview} />
                      : <span className="text-xs text-slate-400">{signatureAssetSnapshot.loading ? 'Loading signature…' : 'No signature uploaded'}</span>}
                  </div>
                  <input ref={signatureInputRef} type="file" accept="image/png,image/jpeg,image/webp,.png,.jpg,.jpeg,.webp" onChange={event => uploadBrandAsset(event, 'chairman-signature')} className="hidden" />
                  <div className="mt-2 flex flex-wrap gap-2">
                    <Button size="sm" variant="outline" disabled={brandAssetUploading !== null} onClick={() => signatureInputRef.current?.click()}>{chairmanSignature ? 'Replace signature' : 'Upload signature'}</Button>
                    {chairmanSignature && <Button size="sm" variant="outline" disabled={brandAssetUploading !== null} onClick={() => removeBrandAsset('chairman-signature')}>Remove</Button>}
                  </div>
                  <label className="mt-3 block text-[11px] font-semibold">Signature size: {design.chairmanSignatureSize}%
                    <input type="range" min="16" max="40" value={design.chairmanSignatureSize} onChange={event => updateDesign(current => {
                      const chairmanSignatureSize = Number(event.target.value)
                      const position = current.positions.back.chairmanSignature || { x: 4, y: 79 }
                      return {
                        ...current,
                        chairmanSignatureSize,
                        positions: {
                          ...current.positions,
                          back: {
                            ...current.positions.back,
                            chairmanSignature: { x: Math.min(position.x, 100 - chairmanSignatureSize - 1, 60), y: Math.min(position.y, 82) },
                          },
                        },
                      }
                    })} className="mt-1 w-full accent-[#001f54]" />
                  </label>
                  <div className="mt-2 grid grid-cols-2 gap-2">
                    <label className="text-[11px] font-semibold">Left: {Math.round(backPositionFor('chairmanSignature').x)}%
                      <input type="range" min="0" max={Math.min(60, 99 - design.chairmanSignatureSize)} value={Math.min(60, 99 - design.chairmanSignatureSize, backPositionFor('chairmanSignature').x)} onChange={event => updateBackPosition('chairmanSignature', { x: Number(event.target.value) })} className="w-full accent-[#001f54]" />
                    </label>
                    <label className="text-[11px] font-semibold">Top: {Math.round(backPositionFor('chairmanSignature').y)}%
                      <input type="range" min="55" max="83" value={Math.min(83, backPositionFor('chairmanSignature').y)} onChange={event => updateBackPosition('chairmanSignature', { y: Number(event.target.value) })} className="w-full accent-[#001f54]" />
                    </label>
                  </div>
                </div>

                <div className="rounded-xl border border-slate-100 p-3">
                  <h3 className="text-sm font-bold">Official Trust seal</h3>
                  <p className="mt-1 text-[11px] text-slate-500">Shared across cards. Transparent seal backgrounds are supported.</p>
                  <div className="mt-2 flex h-16 items-center justify-center rounded-lg bg-slate-50 p-2">
                    {officialSeal
                      ? <img src={officialSeal} alt="Official Trust seal preview" className={styles.assetPreview} />
                      : <span className="text-xs text-slate-400">{sealAssetSnapshot.loading ? 'Loading seal…' : 'No seal uploaded'}</span>}
                  </div>
                  <input ref={sealInputRef} type="file" accept="image/png,image/jpeg,image/webp,.png,.jpg,.jpeg,.webp" onChange={event => uploadBrandAsset(event, 'official-seal')} className="hidden" />
                  <div className="mt-2 flex flex-wrap gap-2">
                    <Button size="sm" variant="outline" disabled={brandAssetUploading !== null} onClick={() => sealInputRef.current?.click()}>{officialSeal ? 'Replace seal' : 'Upload official seal'}</Button>
                    {officialSeal && <Button size="sm" variant="outline" disabled={brandAssetUploading !== null} onClick={() => removeBrandAsset('official-seal')}>Remove</Button>}
                  </div>
                  <label className="mt-3 block text-[11px] font-semibold">Seal size: {design.sealSize}%
                    <input type="range" min="8" max="22" value={design.sealSize} onChange={event => updateDesign(current => {
                      const sealSize = Number(event.target.value)
                      const position = current.positions.back.seal || { x: 40, y: 75 }
                      return {
                        ...current,
                        sealSize,
                        positions: {
                          ...current.positions,
                          back: {
                            ...current.positions.back,
                            seal: {
                              x: Math.min(position.x, 100 - sealSize - 1, 80),
                              y: Math.min(position.y, 100 - (sealSize * 85.6 / 54) - 1, 75),
                            },
                          },
                        },
                      }
                    })} className="mt-1 w-full accent-[#001f54]" />
                  </label>
                  <div className="mt-2 grid grid-cols-2 gap-2">
                    <label className="text-[11px] font-semibold">Left: {Math.round(backPositionFor('seal').x)}%
                      <input type="range" min="0" max={Math.min(80, 99 - design.sealSize)} value={Math.min(80, 99 - design.sealSize, backPositionFor('seal').x)} onChange={event => updateBackPosition('seal', { x: Number(event.target.value) })} className="w-full accent-[#001f54]" />
                    </label>
                    <label className="text-[11px] font-semibold">Top: {Math.round(backPositionFor('seal').y)}%
                      <input type="range" min="50" max={Math.min(75, 99 - (design.sealSize * 85.6 / 54))} value={Math.min(75, 99 - (design.sealSize * 85.6 / 54), backPositionFor('seal').y)} onChange={event => updateBackPosition('seal', { y: Number(event.target.value) })} className="w-full accent-[#001f54]" />
                    </label>
                  </div>
                </div>
              </div>
              <p className="mt-3 text-[11px] text-slate-500">Drag either image in the back-side preview or use its position controls. Signature and seal images are stored once in a separate authorized collection and reused without changing member records.</p>
            </section>

            <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
              <h2 className="mb-3 font-bold">Design templates</h2>
              <div className="flex gap-2">
                <select value={activeTemplate} onChange={event => loadTemplate(event.target.value)} className="h-10 min-w-0 flex-1 rounded-md border border-slate-200 bg-white px-3 text-sm">
                  <option value="">Choose a saved template</option>
                  {templates.map(template => <option key={template.name} value={template.name}>{template.name}</option>)}
                </select>
                {activeTemplate && <Button size="icon" variant="outline" aria-label="Delete template" onClick={() => deleteTemplate(activeTemplate)}><Trash2 className="h-4 w-4" /></Button>}
              </div>
              <div className="mt-2 flex gap-2">
                <Input value={templateName} onChange={event => setTemplateName(event.target.value)} placeholder="New template name" />
                <Button onClick={saveTemplate} className="shrink-0 bg-[#001f54]"><Save className="mr-1 h-4 w-4" />Save</Button>
              </div>
              <p className="mt-2 text-xs text-slate-500">Saved in this browser only. Templates contain no member information.</p>
            </section>

            <section className="rounded-2xl border border-amber-200 bg-amber-50 p-4 text-xs leading-relaxed text-amber-950">
              <strong>Print setup:</strong> Front and back are emitted as consecutive CR80 pages per member. For landscape cards, choose duplex / flip on short edge and Actual size (100%); browser PDF export is available via “Save as PDF”. Preview both sides before printing.
            </section>
          </aside>
        </div>
      </div>
      <div className={styles.printOnly}>
        {printMembers.flatMap((member, index) => [
          renderCard(member, 'front', index),
          renderCard(member, 'back', index),
        ])}
      </div>
    </main>
  )
}
