import dotenv from 'dotenv'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

dotenv.config()

const jwtSecret = process.env.JWT_SECRET
if (!jwtSecret || jwtSecret.length < 32) {
  throw new Error('JWT_SECRET deve conter pelo menos 32 caracteres')
}

const storageDriver = process.env.STORAGE_DRIVER || 'local'
if (!['local', 'r2'].includes(storageDriver)) {
  throw new Error('STORAGE_DRIVER deve ser local ou r2')
}

const r2 = {
  accountId: process.env.R2_ACCOUNT_ID || '',
  accessKeyId: process.env.R2_ACCESS_KEY_ID || '',
  secretAccessKey: process.env.R2_SECRET_ACCESS_KEY || '',
  bucketName: process.env.R2_BUCKET_NAME || '',
}
if (
  storageDriver === 'r2'
  && Object.values(r2).some((value) => !value)
) {
  throw new Error('Configure R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY e R2_BUCKET_NAME')
}

const backendDirectory = fileURLToPath(new URL('../../', import.meta.url))

export const env = {
  port: Number(process.env.PORT || 3000),
  frontendUrl: process.env.FRONTEND_URL || 'http://localhost:5173',
  jwtSecret,
  databaseUrl: process.env.DATABASE_URL || '',
  storageDirectory: process.env.STORAGE_DIR
    ? resolve(process.env.STORAGE_DIR)
    : join(backendDirectory, 'storage'),
  storageDriver,
  r2,
  postgres: {
    host: process.env.PG_HOST || 'localhost',
    port: Number(process.env.PG_PORT || 5432),
    user: process.env.PG_USER || 'postgres',
    password: process.env.PG_PASSWORD || '',
    database: process.env.PG_DATABASE || 'treino_app',
  },
}
