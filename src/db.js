import pg from 'pg'
import { env } from './config/env.js'

const { Pool } = pg

export const pool = new Pool(
  env.databaseUrl
    ? { connectionString: env.databaseUrl }
    : env.postgres,
)
