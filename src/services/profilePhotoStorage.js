import { mkdir } from 'node:fs/promises'
import { randomUUID } from 'node:crypto'
import { basename, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const backendDirectory = fileURLToPath(new URL('../../', import.meta.url))
export const profilePhotoDirectory = join(backendDirectory, 'storage', 'profile-photos')

export async function ensureProfilePhotoDirectory() {
  await mkdir(profilePhotoDirectory, { recursive: true })
}

export function createProfilePhotoFilename(extension) {
  return `${randomUUID()}.${extension}`
}

export function profilePhotoPath(filename) {
  if (!filename || basename(filename) !== filename) {
    throw new Error('Nome de arquivo de foto inválido no banco de dados.')
  }
  return join(profilePhotoDirectory, filename)
}
