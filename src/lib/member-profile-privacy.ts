export const MEMBER_PRIVATE_FIELDS = [
  'aadhaar',
  'pan',
  'identityType',
  'identityNumber',
  'uploadedDocuments',
  'documents',
] as const

export type MemberPrivateField = (typeof MEMBER_PRIVATE_FIELDS)[number]

export function splitMemberPrivateFields(profile: object): {
  publicProfile: Record<string, unknown>
  privateProfile: Partial<Record<MemberPrivateField, unknown>>
} {
  const publicProfile = { ...profile } as Record<string, unknown>
  const privateProfile: Partial<Record<MemberPrivateField, unknown>> = {}

  for (const field of MEMBER_PRIVATE_FIELDS) {
    if (field in publicProfile) {
      if (publicProfile[field] !== undefined) {
        privateProfile[field] = publicProfile[field]
      }
      delete publicProfile[field]
    }
  }

  return { publicProfile, privateProfile }
}
