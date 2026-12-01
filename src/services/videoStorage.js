import { createReadStream } from 'node:fs'
import { mkdir, rename, stat, unlink } from 'node:fs/promises'
import { basename, join } from 'node:path'
import { randomUUID } from 'node:crypto'
import { env } from '../config/env.js'
import {
  createStoredObjectUrl,
  deleteStoredObject,
  putStoredObject,
} from './objectStorage.js'

export const videoDirectory = join(env.storageDirectory, 'videos')
export const temporaryVideoDirectory = join(env.storageDirectory, 'tmp')

export async function ensureVideoDirectories() {
  const directories = [mkdir(temporaryVideoDirectory, { recursive: true })]
  if (env.storageDriver === 'local') {
    directories.push(mkdir(videoDirectory, { recursive: true }))
  }
  await Promise.all(directories)
}

export function createVideoFilename(extension) {
  return `${randomUUID()}.${extension}`
}

export function videoPath(filename) {
  if (!filename || basename(filename) !== filename) {
    throw new Error('Nome de arquivo de vídeo inválido no banco de dados.')
  }
  return join(videoDirectory, filename)
}

function videoKey(filename) {
  if (!filename || basename(filename) !== filename) {
    throw new Error('Nome de arquivo de vídeo inválido no banco de dados.')
  }
  return `videos/${filename}`
}

export async function saveVideoFile(temporaryPath, filename, contentType) {
  if (env.storageDriver === 'r2') {
    const file = await stat(temporaryPath)
    await putStoredObject({
      key: videoKey(filename),
      body: createReadStream(temporaryPath),
      contentType,
      contentLength: file.size,
    })
    try {
      await unlink(temporaryPath)
    } catch (error) {
      try {
        await deleteStoredObject(videoKey(filename))
      } catch (cleanupError) {
        console.error('Não foi possível remover vídeo após falha ao limpar o arquivo temporário:', cleanupError)
      }
      throw error
    }
    return
  }

  await rename(temporaryPath, videoPath(filename))
}

export async function deleteVideoFile(filename) {
  if (env.storageDriver === 'r2') {
    await deleteStoredObject(videoKey(filename))
    return
  }

  try {
    await unlink(videoPath(filename))
  } catch (error) {
    if (error.code !== 'ENOENT') throw error
  }
}

export async function getVideoDelivery(filename) {
  if (env.storageDriver === 'r2') {
    return { url: await createStoredObjectUrl(videoKey(filename)) }
  }
  return { path: videoPath(filename) }
}

export async function removeTemporaryVideo(path) {
  try {
    await unlink(path)
  } catch (error) {
    if (error.code !== 'ENOENT') throw error
  }
}
