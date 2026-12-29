'use client'

import React, { useMemo } from 'react'
import { useParams } from 'next/navigation'
import { parse } from 'date-fns'
import { doc } from 'firebase/firestore'
import { BadgeCheck, Loader2, ShieldAlert } from 'lucide-react'
import { useDoc, useFirestore, useMemoFirebase } from '@/firebase'

type VerificationRecord = {
  memberId?: string
  name?: string
  designation?: string
  status?: string
  expiryDate?: string
}

function currentStatus(record: VerificationRecord): string {
  const status = (record.status || '').trim().toLowerCase()
  if (status === 'expired') return 'Expired'
  if (['inactive', 'terminated', 'suspended', 'cancelled'].includes(status)) return 'Inactive'
  const nativeDate = record.expiryDate ? new Date(record.expiryDate) : null
  const expiry = record.expiryDate
    ? nativeDate && !Number.isNaN(nativeDate.getTime()) ? nativeDate : parse(record.expiryDate, 'PPP', new Date())
    : null
  if (expiry && !Number.isNaN(expiry.getTime())) {
    expiry.setHours(23, 59, 59, 999)
    if (expiry < new Date()) return 'Expired'
  }
  if (status === 'active') return 'Active'
  return 'Unknown'
}

export default function VerifyMembershipPage() {
  const params = useParams<{ token: string }>()
  const token = typeof params.token === 'string' ? params.token : ''
  const db = useFirestore()
  const validToken = /^[a-f0-9]{64}$/.test(token)
  const verificationRef = useMemoFirebase(() => {
    if (!db || !validToken) return null
    return doc(db, 'membershipCardVerifications', token)
  }, [db, token, validToken])
  const { data, loading, error } = useDoc(verificationRef)
  const record = data as VerificationRecord | null
  const membershipStatus = useMemo(() => record ? currentStatus(record) : 'Unknown', [record])

  return (
    <main className="mx-auto flex min-h-[65vh] max-w-2xl items-center px-4 py-12">
      <section className="w-full overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-xl">
        <div className="h-2 bg-gradient-to-r from-[#001f54] via-[#c91010] to-[#d4af37]" />
        <div className="p-6 sm:p-10">
          <p className="text-xs font-bold uppercase tracking-[0.2em] text-[#c91010]">Human Rights Affairs Trust</p>
          <h1 className="mt-2 text-2xl font-black text-[#001f54] sm:text-3xl">Membership Verification</h1>
          {loading ? (
            <div className="flex items-center gap-3 py-12 text-sm text-slate-500">
              <Loader2 className="h-5 w-5 animate-spin" /> Checking the secure membership record…
            </div>
          ) : !validToken || error || !record ? (
            <div className="mt-8 rounded-2xl border border-amber-200 bg-amber-50 p-5 text-amber-950">
              <ShieldAlert className="mb-3 h-6 w-6" />
              <h2 className="font-bold">Verification record unavailable</h2>
              <p className="mt-1 text-sm">This verification link is invalid, revoked, or could not be checked. Contact the Trust to confirm membership.</p>
            </div>
          ) : (
            <div className="mt-8">
              <div className={`mb-5 inline-flex items-center gap-2 rounded-full px-3 py-1.5 text-sm font-bold ${
                membershipStatus === 'Active' ? 'bg-emerald-50 text-emerald-800' :
                membershipStatus === 'Expired' ? 'bg-amber-50 text-amber-800' :
                membershipStatus === 'Inactive' ? 'bg-red-50 text-red-800' : 'bg-slate-100 text-slate-700'
              }`}>
                <BadgeCheck className="h-4 w-4" /> {membershipStatus} membership
              </div>
              <dl className="grid gap-4 border-t border-slate-100 pt-5 sm:grid-cols-2">
                <div>
                  <dt className="text-xs font-bold uppercase tracking-wider text-slate-400">Member ID</dt>
                  <dd className="mt-1 font-mono text-lg font-bold text-slate-900">{record.memberId || 'Not available'}</dd>
                </div>
                <div>
                  <dt className="text-xs font-bold uppercase tracking-wider text-slate-400">Member Name</dt>
                  <dd className="mt-1 text-lg font-bold text-slate-900">{record.name || 'Not available'}</dd>
                </div>
                <div className="sm:col-span-2">
                  <dt className="text-xs font-bold uppercase tracking-wider text-slate-400">Designation</dt>
                  <dd className="mt-1 font-semibold text-slate-800">{record.designation || 'Not available'}</dd>
                </div>
              </dl>
              <p className="mt-7 border-t border-slate-100 pt-4 text-xs leading-relaxed text-slate-500">
                This page confirms only the membership information listed above. It does not publish private contact, address, identity-document, or photograph data.
              </p>
            </div>
          )}
        </div>
      </section>
    </main>
  )
}
