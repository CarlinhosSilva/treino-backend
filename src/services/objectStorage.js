import {
  DeleteObjectCommand,
  GetObjectCommand,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3'
import { getSignedUrl } from '@aws-sdk/s3-request-presigner'
import { env } from '../config/env.js'

const client = env.storageDriver === 'r2'
  ? new S3Client({
    region: 'auto',
    endpoint: `https://${env.r2.accountId}.r2.cloudflarestorage.com`,
    forcePathStyle: true,
    credentials: {
      accessKeyId: env.r2.accessKeyId,
      secretAccessKey: env.r2.secretAccessKey,
    },
  })
  : null

export async function putStoredObject({ key, body, contentType, contentLength }) {
  if (!client) throw new Error('O armazenamento R2 não está habilitado.')
  await client.send(new PutObjectCommand({
    Bucket: env.r2.bucketName,
    Key: key,
    Body: body,
    ContentType: contentType,
    ContentLength: contentLength,
  }))
}

export async function deleteStoredObject(key) {
  if (!client) throw new Error('O armazenamento R2 não está habilitado.')
  await client.send(new DeleteObjectCommand({
    Bucket: env.r2.bucketName,
    Key: key,
  }))
}

export async function createStoredObjectUrl(key) {
  if (!client) throw new Error('O armazenamento R2 não está habilitado.')
  return getSignedUrl(
    client,
    new GetObjectCommand({
      Bucket: env.r2.bucketName,
      Key: key,
      ResponseCacheControl: 'private, no-store',
    }),
    { expiresIn: 300 },
  )
}
