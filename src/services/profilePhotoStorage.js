import { mkdir, unlink, writeFile } from 'node:fs/promises'
import { randomUUID } from 'node:crypto'
import { basename, join } from 'node:path'
import { env } from '../config/env.js'
import {
  createStoredObjectUrl,
  deleteStoredObject,
  putStoredObject,
} from './objectStorage.js'

export const profilePhotoDirectory = join(env.storageDirectory, 'profile-photos')

export async function ensureProfilePhotoDirectory() {
  if (env.storageDriver === 'local') {
    await mkdir(profilePhotoDirectory, { recursive: true })
  }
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

function profilePhotoKey(filename) {
  if (!filename || basename(filename) !== filename) {
    throw new Error('Nome de arquivo de foto inválido no banco de dados.')
  }
  return `profile-photos/${filename}`
}

export async function saveProfilePhoto(filename, buffer, contentType) {
  if (env.storageDriver === 'r2') {
    await putStoredObject({
      key: profilePhotoKey(filename),
      body: buffer,
      contentType,
      contentLength: buffer.length,
    })
    return
  }

  await ensureProfilePhotoDirectory()
  await writeFile(profilePhotoPath(filename), buffer, { flag: 'wx' })
}

export async function deleteProfilePhoto(filename) {
  if (env.storageDriver === 'r2') {
    await deleteStoredObject(profilePhotoKey(filename))
    return
  }

  try {
    await unlink(profilePhotoPath(filename))
  } catch (error) {
    if (error.code !== 'ENOENT') throw error
  }
}

export async function getProfilePhotoDelivery(filename) {
  if (env.storageDriver === 'r2') {
    return { url: await createStoredObjectUrl(profilePhotoKey(filename)) }
  }
  return { path: profilePhotoPath(filename) }
}
